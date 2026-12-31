/* eslint-disable @typescript-eslint/no-require-imports */
// Characters of other members (bootstrap/0038): the lookup, and where works are stored.
// The rule itself is checked in 0038_shared_characters_verify.sql. node --test scripts/test-shared-characters.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const sandbox = { exports: {}, require: (name) => {
  if (name === "@/lib/server/result-feedback") return { isMissingFeedbackSchema: (error) => error?.code === "PGRST202" };
  throw new Error(`unexpected import ${name}`);
} };
vm.runInNewContext(ts.transpileModule(read("lib/server/character-access.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, sandbox);
const { sharedCharacters } = sandbox.exports;
const db = (answer, calls = []) => ({ calls, rpc: async (...call) => { calls.push(call); return answer; } });

test("asks the database only about characters that are not the member's own", async () => {
  const own = db({ data: [], error: null });
  assert.equal((await sharedCharacters(own, "me", [])).length, 0);
  assert.equal(own.calls.length, 0);
  const other = db({ data: [{ id: "c", name: "n" }], error: null });
  assert.equal((await sharedCharacters(other, "me", ["c"]))[0].name, "n");
  assert.equal(JSON.stringify(other.calls), JSON.stringify([["shared_characters_for", { p_user: "me", p_ids: ["c"] }]]));
});

test("before 0038 nothing is shared; any other error is not hidden", async () => {
  assert.equal((await sharedCharacters(db({ data: null, error: { code: "PGRST202" } }), "me", ["c"])).length, 0);
  await assert.rejects(sharedCharacters(db({ data: null, error: Object.assign(new Error("down"), { code: "57014" }) }), "me", ["c"]), /down/);
});

test("a work is stored under the member who made it, so the maker of the character leaving cannot remove it", () => {
  for (const [file, stored] of [["lib/generation/run.ts", "${gen.owner}/"], ["lib/jobs/demo.ts", "${gen?.owner ?? "], ["app/api/generate/route.ts", "${user.id}/"]]) {
    assert.ok(read(file).includes("Path = `" + stored), file);
    assert.doesNotMatch(read(file), /Path = `\$\{(gen\??\.character_id|primaryId)/, file);
  }
});

const crypto = require("node:crypto");
const kits = { log: [] };
const shared = { exports: {}, require: (name) => ({
  "node:crypto": crypto,
  "@/lib/feed/public-images": { publicImageUrl: (kind, id) => `/api/public-images/${kind}/${id}` },
  "@/lib/server/creators": { authorsFor: async (owners) => new Map(owners.map((owner) => [owner, { id: "p-" + owner, name: "N-" + owner, avatar: null }])) },
  "@/lib/server/log": { logFailure: (scope) => kits.log.push(scope) },
  "@/lib/server/result-feedback": { isMissingFeedbackSchema: (error) => error?.code === "42P01" },
})[name] };
vm.runInNewContext(ts.transpileModule(read("lib/server/shared-characters.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, shared);
const { workCast, characterImageId } = shared.exports;
const tables = (answers) => ({ from: (table) => {
  const q = new Proxy({}, { get: (_t, key) => key === "then" ? (ok) => ok({ data: [], error: null, ...answers[table] }) : () => q });
  return q;
} });
const row = (id, owner, visibility, deleted_at = null) => ({ id, owner, name: "name-" + id, ref_path: `folder-${id}/front.png`, meta: {}, visibility, deleted_at });
const cast = async (viewer, characters, saves = []) => JSON.parse(JSON.stringify(await workCast(tables({
  generation_characters: { data: characters.map((c, sort) => ({ character_id: c.id, sort })) }, characters: { data: characters },
  character_saves: { data: saves.map((character_id) => ({ character_id })) },
}), "work", "author", viewer)));

test("a public work names the makers of shared and borrowed characters, never a private one of its own author", async () => {
  assert.deepEqual(await cast(null, [row("a", "author", "private")]), []);
  const open = [row("a", "author", "shared"), row("b", "other", "shared")];
  assert.deepEqual((await cast(null, open)).map((c) => [c.state, c.name, c.maker.name]), [["open", "name-a", "N-author"], ["open", "name-b", "N-other"]]);
  assert.deepEqual((await cast("author", open, ["b"])).map((c) => c.state), ["mine", "saved"]);
  // Not shared any more, deleted, or its maker left: only the maker's name, or nothing at all about it.
  assert.deepEqual(await cast("author", [row("b", "other", "private"), row("c", "other", "shared", "2026-12-31"), row("d", null, "private", "2026-12-31")]), [
    { state: "closed", maker: { id: "p-other", name: "N-other", avatar: null } }, { state: "closed", maker: { id: "p-other", name: "N-other", avatar: null } }, { state: "closed", maker: null }]);
  assert.doesNotMatch(JSON.stringify(await cast(null, open)), /folder-|"owner"/);
});

test("before 0038 or on an error the work is shown without its characters", async () => {
  const run = (error) => workCast(tables({ generation_characters: { data: [{ character_id: "a" }] }, characters: { data: null, error } }), "work", "author", null);
  assert.equal((await run({ code: "42703" })).length, 0);
  assert.equal(kits.log.length, 0);
  assert.equal((await run({ code: "57014" })).length, 0);
  assert.equal(kits.log.length, 1);
});

test("a shared picture's address changes with the picture", () => {
  assert.notEqual(characterImageId("a", "x/1.png"), characterImageId("a", "x/2.png"));
});
