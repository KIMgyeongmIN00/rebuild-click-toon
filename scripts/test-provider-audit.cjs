/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
let writes = [];
const oldLoad = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/supabase/server") return { serverSupabase: () => ({ from: (table) => ({ upsert: async (row, options) => { writes.push({ table, row, options }); return { error: null }; } }) }) };
  return oldLoad.call(this, name, ...args);
};
const { recordProviderAudit } = require("../lib/generation/provider-audit.ts");
const valid = { provider: "openai", model: "gpt-image-2", requestId: null, durationMs: 7, usage: null };

test("stores minimal metadata and makes callback replays idempotent", async () => {
  writes = [];
  await recordProviderAudit("generation-id", { ...valid, prompt: "must not be saved" });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].table, "generation_provider_audit");
  assert.deepEqual(writes[0].options, { onConflict: "generation_id", ignoreDuplicates: true });
  assert.equal(writes[0].row.input_text_tokens, null);
  assert.equal("prompt" in writes[0].row, false);
});

test("rejects bad provider and invalid or negative counts", async () => {
  writes = [];
  await assert.rejects(recordProviderAudit("x", { ...valid, provider: "unknown" }));
  await assert.rejects(recordProviderAudit("x", { ...valid, durationMs: -1 }));
  await assert.rejects(recordProviderAudit("x", { ...valid, usage: { inputTextTokens: -2 } }));
  assert.equal(writes.length, 0);
});
