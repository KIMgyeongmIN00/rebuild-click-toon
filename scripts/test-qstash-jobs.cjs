/* eslint-disable @typescript-eslint/no-require-imports */
// QStash job queue, delivery route and reaper schedule: node --test scripts/test-qstash-jobs.cjs
// The QStash SDK, Supabase and the generation runner are stubbed; no network calls are made.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test, beforeEach } = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText, filename);

const generationId = "11111111-2222-4333-8444-555555555555";
let failWrite, published, verifyCalls, signatureValid, claim, rowStatus, runImpl, calls, reapQueryName;
beforeEach(() => {
  failWrite = false; published = []; verifyCalls = []; signatureValid = true; claim = true; rowStatus = "processing";
  calls = []; reapQueryName = null;
  runImpl = async () => ({ resultPath: "c/x.png", model: "m", prompt: "p", audit: { provider: "openai", model: "m", requestId: null, durationMs: 5, usage: null } });
});

const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/ui/friendly-error" || name === "@/lib/server/log") return require(require("node:path").join(__dirname, "..", `${name.slice(2)}.ts`));
  const mocks = {
    "@upstash/qstash": {
      Client: class { async publishJSON(request) { published.push(request); return { messageId: "msg" }; } },
      Receiver: class {
        constructor(config) { this.config = config; }
        async verify(request) { verifyCalls.push({ ...request, config: this.config }); if (!signatureValid) throw new Error("bad signature"); return true; }
      },
    },
    "next/server": { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) }, after: () => {} },
    "@/lib/supabase/server": { serverSupabase: () => ({ rpc: async (name) => { reapQueryName = name; return { data: [], error: null }; },
      from: () => ({ select() { return this; }, eq() { return this; }, async maybeSingle() { calls.push("read-status"); return { data: { status: rowStatus }, error: null }; } }) }) },
    "@/lib/generation/finalize": {
      markProcessing: async () => { calls.push("claim"); return claim; },
      markDone: async (id, out) => { calls.push(["done", id, out.resultPath]); },
      markFailed: async (id, message) => { if (failWrite) throw new Error("fixture"); calls.push(["failed", id, message]); },
    },
    "@/lib/generation/provider-audit": { recordProviderAudit: async (id, audit) => { calls.push(["audit", id, audit.provider]); } },
    "@/lib/server/result-feedback": { recordGenerationRag: async (id, audit) => { calls.push(["rag", id, audit.provider]); } },
    "@/lib/generation/run": { runGeneration: async (id) => { calls.push(["run", id]); return runImpl(); } },
    "@/lib/server/account-object-cleanup": { reapAccountObjects: async () => {} },
    "@/lib/rag/index-queue": { dispatchVisualIndexJobs: async () => ({ skipped: "disabled" }) },
    "@/lib/rag/pose-example-index": { dispatchPoseExampleJobs: async () => ({ skipped: "disabled" }) },
    "@/lib/analytics/generation": { trackGenerationOutcome: () => {} },
  };
  if (name === "@/lib/jobs/qstash") return require(path.join(__dirname, "../lib/jobs/qstash.ts"));
  return name in mocks ? mocks[name] : load.call(this, name, ...args);
};
const qstash = require("../lib/jobs/qstash.ts");
const run = require("../app/api/jobs/run/route.ts");
const reap = require("../app/api/jobs/reap/route.ts");

const env = { APP_URL: "https://app.example", QSTASH_TOKEN: "t", QSTASH_CURRENT_SIGNING_KEY: "c", QSTASH_NEXT_SIGNING_KEY: "n" };
async function withEnv(values, fn) {
  const saved = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  try { return await fn(); } finally {
    for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}
const request = (body, headers = {}) => ({
  text: async () => body,
  headers: new Headers({ "upstash-signature": "sig", ...headers }),
  nextUrl: { origin: "http://internal.example" },
});
const deliver = (headers, body = JSON.stringify({ generationId })) => withEnv(env, () => run.POST(request(body, headers)));

test("configuration needs a token and both signing keys, or the dev server outside production", () => {
  assert.equal(qstash.qstashConfigured({}), false);
  assert.equal(qstash.qstashConfigured({ QSTASH_TOKEN: "t", QSTASH_CURRENT_SIGNING_KEY: "c" }), false);
  assert.equal(qstash.qstashConfigured({ QSTASH_TOKEN: "t", QSTASH_CURRENT_SIGNING_KEY: "c", QSTASH_NEXT_SIGNING_KEY: "n" }), true);
  assert.equal(qstash.qstashConfigured({ QSTASH_DEV: "true", NODE_ENV: "development" }), true);
  assert.equal(qstash.qstashConfigured({ QSTASH_DEV: "true", NODE_ENV: "production" }), false);
});

test("enqueue publishes one deduplicated message to the run route with two attempts in total", async () => {
  await qstash.makeQstashQueue("https://app.example").enqueue({ generationId });
  assert.deepEqual(published, [{
    url: "https://app.example/api/jobs/run",
    body: { generationId },
    retries: 1,
    timeout: "15m",
    deduplicationId: `generation-${generationId}`,
  }]);
});

test("an unsigned or forged delivery is rejected before any work, against the APP_URL route", async () => {
  signatureValid = false;
  assert.equal((await deliver()).status, 401);
  assert.equal(verifyCalls[0].url, "https://app.example/api/jobs/run");
  assert.deepEqual(calls, []);
  const missing = await withEnv(env, () => run.POST({ ...request(JSON.stringify({ generationId })), headers: new Headers() }));
  assert.equal(missing.status, 401);
  assert.deepEqual(calls, []);
});

test("without QStash configured the route refuses to run", async () => {
  const response = await withEnv({ QSTASH_TOKEN: "", QSTASH_DEV: "", NODE_ENV: "production" }, () => run.POST(request("{}")));
  assert.equal(response.status, 503);
});

test("a claimed job runs once, is marked done and records the provider audit and its retrieval use", async () => {
  const response = await deliver({ "upstash-retried": "0" });
  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["claim", ["run", generationId], ["done", generationId, "c/x.png"], ["audit", generationId, "openai"], ["rag", generationId, "openai"]]);
});

test("a duplicate first delivery of an already claimed or finished job does nothing", async () => {
  claim = false;
  const response = await deliver({ "upstash-retried": "0" });
  assert.deepEqual(response.body, { ok: true, skipped: true });
  assert.deepEqual(calls, ["claim"]);
});

test("a failed first attempt answers 500 so QStash retries, without failing the row", async () => {
  runImpl = async () => { throw new Error("provider timeout"); };
  const response = await deliver({ "upstash-retried": "0" });
  assert.equal(response.status, 500);
  assert.ok(!calls.some((call) => Array.isArray(call) && call[0] === "failed"));
});

test("the retry resumes the job left processing; its failure is final and answered 200", async () => {
  claim = false; rowStatus = "processing";
  runImpl = async () => { throw new Error("provider timeout"); };
  const response = await deliver({ "upstash-retried": "1" });
  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["claim", "read-status", ["run", generationId], ["failed", generationId, "provider timeout"]]);
});

test("a retry of a job that already finished does nothing", async () => {
  claim = false; rowStatus = "done";
  const response = await deliver({ "upstash-retried": "1" });
  assert.deepEqual(response.body, { ok: true, skipped: true });
  assert.deepEqual(calls, ["claim", "read-status"]);
});

test("a signed but malformed message is acknowledged and not retried", async () => {
  const response = await deliver({}, JSON.stringify({ generationId: "not-a-uuid" }));
  assert.equal(response.status, 200);
  assert.deepEqual(calls, []);
});

test("the reaper accepts a signed QStash schedule call", async () => {
  const response = await withEnv(env, () => { calls.push("reap"); return reap.POST(request("{}")); });
  assert.equal(response.status, 200);
  assert.equal(verifyCalls.at(-1).url, "https://app.example/api/jobs/reap");
  assert.equal(reapQueryName, "generation_reap_candidates");
  signatureValid = false;
  const forged = await withEnv(env, () => { calls.push("reap"); return reap.POST(request("{}")); });
  assert.equal(forged.status, 401);
});

test("a failed final refund returns 500 and emits a fixed operation without job data", async () => {
  const reporting = require("../lib/observability/report.ts");
  const seen = [];
  reporting.setErrorSink(({ tags }) => seen.push(tags));
  try {
    runImpl = async () => { throw new Error("fixture"); };
    failWrite = true;
    const response = await deliver({ "upstash-retried": "1" });
    assert.equal(response.status, 500);
    assert.ok(seen.some(tags => tags.operation === "generation.fail_atomic"));
    assert.doesNotMatch(JSON.stringify(seen), new RegExp(generationId + "|fixture"));
  } finally { reporting.setErrorSink(null); }
});
