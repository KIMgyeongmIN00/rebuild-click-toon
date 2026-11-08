/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");

process.chdir(path.resolve(__dirname, ".."));
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.resolve(name.slice(2)) : name, ...args);
};
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } },
).outputText, filename);

const { loadGenerationCharactersOrdered } = require("../lib/generation/characters.ts");
const a = "746e7915-dfa7-4322-8051-5a17c0216a13";
const b = "56c34b04-46f0-4dbc-9c72-3118b56e3235";
const character = (id, name) => ({ id, name, ref_path: `${id}/ref.png`, meta: { mainConcept: "original" }, deleted_at: null });
const original = [character(a, "first"), character(b, "second")];
const gen = { id: "generation", owner: "owner", input_snapshot_required: true };

function db(snapshot, characters = [], error = null) {
  const calls = [];
  return {
    calls,
    from(table) {
      calls.push(table);
      const query = {
        select() { return this; },
        eq(key, value) { calls.push([key, value]); return this; },
        maybeSingle: async () => ({ data: snapshot === undefined ? null : { character_snapshot: snapshot }, error }),
        in: async () => ({ data: characters, error: null }),
      };
      return query;
    },
  };
}

test("new jobs use ordered snapshots even when current character data changes", async () => {
  const client = db(original, [character(a, "changed")]);
  const result = await loadGenerationCharactersOrdered(client, gen, [a, b]);
  assert.deepEqual(result.map((c) => c.name), ["first", "second"]);
  assert.equal(client.calls.includes("characters"), false);
  assert.ok(client.calls.some((c) => Array.isArray(c) && c[0] === "owner" && c[1] === gen.owner));
});

test("new jobs fail closed on missing, null, malformed, reordered, or duplicate snapshots", async () => {
  for (const snapshot of [undefined, null, [], [original[1], original[0]], [original[0]], [{ ...original[0], ref_path: "" }, original[1]], [{ ...original[0], meta: {} }, original[1]], [original[0], original[0]]]) {
    const client = db(snapshot, original);
    await assert.rejects(loadGenerationCharactersOrdered(client, gen, [a, b]));
    assert.equal(client.calls.includes("characters"), false);
  }
});

test("snapshot query errors never fall back to current data", async () => {
  const client = db(undefined, original, new Error("unavailable"));
  await assert.rejects(loadGenerationCharactersOrdered(client, gen, [a, b]), /unavailable/);
  assert.equal(client.calls.includes("characters"), false);
});

test("legacy jobs load current characters in pose order", async () => {
  const client = db(undefined, [character(b, "second"), character(a, "first")]);
  const result = await loadGenerationCharactersOrdered(client, { ...gen, input_snapshot_required: false }, [a, b]);
  assert.deepEqual(result.map((c) => c.name), ["first", "second"]);
  assert.deepEqual(client.calls, ["characters"]);
});
