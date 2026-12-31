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
