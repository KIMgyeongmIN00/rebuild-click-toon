/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");

require.extensions[".ts"] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, file);
const filename = require.resolve("../lib/server/ai-call-tracking.ts");
const imported = new Module(filename, module);
imported.filename = filename;
imported.paths = Module._nodeModulePaths(require("node:path").dirname(filename));
imported._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
const { trackOpenAICall } = imported.exports;
const traceId = "eeb6b0fc-1976-490a-8177-56d8a5806afe";

async function capture(options, response) {
  const rows = [];
  const returned = await trackOpenAICall({ ...options, traceId, writeEvent: async (row) => { rows.push(row); } }, async () => response);
  assert.strictEqual(returned, response);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].trace_id, traceId);
  return rows[0];
}

test("charges embedding input and logs shape without vector or prompt", async () => {
  const row = await capture({
    operation: "rag_query_embedding", model: "text-embedding-3-small",
    input: { texts: ["private input"], sourceKind: "private/path" },
  }, { usage: { prompt_tokens: 20, total_tokens: 20 }, data: [{ embedding: [0.5, 1] }], _request_id: "req_example" });
  assert.equal(row.input_tokens, 20);
  assert.equal(row.cost_usd.toFixed(12), "0.000000400000");
  assert.equal(row.provider_request_id, "req_example");
  assert.deepEqual(row.output_meta, { type: "embedding", count: 1, dimensions: 2 });
  assert.match(row.input_meta.texts[0].sha256, /^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(row), /private/);
});

test("prices Terra cache hits and writes and counts reasoning within output", async () => {
  const row = await capture({ operation: "scene_analysis", model: "gpt-6.1-terra" }, {
    usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120,
      input_tokens_details: { cached_tokens: 60, cache_write_tokens: 20 }, output_tokens_details: { reasoning_tokens: 5 } },
    output_text: '{"secret":"raw output"}', status: "completed",
  });
  assert.equal(row.cost_usd, 0.000148);
  assert.equal(row.reasoning_tokens, 5);
  assert.equal(row.output_meta.text.bytes, 23);
  assert.doesNotMatch(JSON.stringify(row), /raw output/);
});

test("prices image text, image, and cache split; missing modality leaves cost unknown", async () => {
  const options = { operation: "image_generation", model: "gpt-image-2.6-sunburst",
    input: { images: [{ bytes: 300, role: "rag_reference" }] } };
  const usage = { input_tokens: 300, output_tokens: 100, total_tokens: 400,
    input_tokens_details: { text_tokens: 100, image_tokens: 200, cached_tokens: 50, cached_text_tokens: 20, cached_image_tokens: 30 } };
  const row = await capture(options, { usage, data: [{ b64_json: "secret-image" }], size: "864x1152" });
  assert.equal(row.cost_usd, 0.004845);
  assert.equal(row.input_meta.images[0].role, "rag_reference");
  assert.equal(row.output_meta.width, 864);
  assert.doesNotMatch(JSON.stringify(row), /secret-image/);
  delete usage.input_tokens_details.cached_text_tokens;
  delete usage.input_tokens_details.cached_image_tokens;
  assert.equal((await capture(options, { usage })).cost_usd, null);
});

test("provider rejection is logged once with sanitized error and is rethrown", async () => {
  const error = Object.assign(new Error("private detail"), { status: 429, request_id: "req_throttle" });
  const rows = [];
  await assert.rejects(trackOpenAICall({
    operation: "reference_pose_observe", model: "unknown-model", writeEvent: async (row) => { rows.push(row); },
  }, async () => { throw error; }), (received) => received === error);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "error");
  assert.equal(rows[0].error_code, "http_429");
  assert.equal(rows[0].cost_usd, null);
  assert.doesNotMatch(JSON.stringify(rows), /private detail/);
});

test("failure to persist does not invalidate a successful provider response", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const response = { data: [], usage: {} };
  assert.strictEqual(await trackOpenAICall({
    operation: "rag_backfill_embedding", model: "text-embedding-3-small",
    writeEvent: async () => { throw new Error("database URL"); },
  }, async () => response), response);
  assert.equal(log.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(log.mock.calls[0].arguments), /database URL/);
});
