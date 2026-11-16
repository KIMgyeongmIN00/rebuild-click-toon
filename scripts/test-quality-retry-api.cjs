/* eslint-disable @typescript-eslint/no-require-imports */
// Route behavior with mocked services; SQL concurrency and provider dispatch require integration tests.
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
process.chdir(path.resolve(__dirname, ".."));
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);

const sourceId = "11111111-1111-4111-8111-111111111111";
const retryId = "22222222-2222-4222-8222-222222222222";
let user, rpcResult, jobStatus, calls, sourcePose, demo;
const queue = { enqueue: async (job) => calls.push(["enqueue", job]) };
const db = {
  rpc: async (name, args) => { calls.push([name, args]); return rpcResult; },
  from: () => ({ select() { return this; }, eq() { return this; },
    async maybeSingle() { return { data: { pose: sourcePose }, error: null }; },
    async single() { return { data: { status: jobStatus }, error: null }; } }),
};
const load = Module._load;
Module._load = function (name, ...args) {
  const mocks = {
    "@/lib/supabase/server": { serverSupabase: () => db },
    "@/lib/supabase/session": { getSessionUser: async () => user },
    "@/lib/demo": { isDemoMode: async () => demo },
    "@/lib/jobs/demo": { demoQueue: queue },
    "@/lib/jobs/stub": { stubQueue: queue },
    "@/lib/jobs/trigger": { makeTriggerQueue: () => queue },
    "@/lib/jobs/qstash": { qstashConfigured: () => false, makeQstashQueue: () => queue },
    "@/types/pose": { MAX_FIGURES: 2 },
  };
  return name in mocks ? mocks[name] : load.call(this, name, ...args);
};
const { NextRequest } = require("next/server");
const { POST } = require("../app/api/generations/[id]/retry/route.ts");
beforeEach(() => { user = { id: "owner" }; rpcResult = { data: retryId, error: null }; jobStatus = "queued"; calls = []; sourcePose = { figures: [{ id: "f1" }] }; demo = false; });
const request = (body, id = sourceId) => POST(new NextRequest("http://localhost/test", {
  method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
}), { params: Promise.resolve({ id }) });

test("production without Trigger rejects before creating a quality retry", async () => {
  const originalEnv = process.env.NODE_ENV;
  const originalKey = process.env.TRIGGER_SECRET_KEY;
  process.env.NODE_ENV = "production";
  delete process.env.TRIGGER_SECRET_KEY;
  try {
    const response = await request({ idempotencyKey: "key" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "GENERATION_UNAVAILABLE");
    assert.equal(calls.length, 0);
    demo = true;
    assert.equal((await request({ idempotencyKey: "key" })).status, 202);
  } finally {
    if (originalEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalEnv;
    if (originalKey === undefined) delete process.env.TRIGGER_SECRET_KEY; else process.env.TRIGGER_SECRET_KEY = originalKey;
  }
});

test("login and a valid identifier are required", async () => {
  user = null;
  assert.equal((await request({ idempotencyKey: "key" })).status, 401);
  user = { id: "owner" };
  assert.equal((await request({ idempotencyKey: "key" }, "bad-id")).status, 404);
  assert.equal(calls.length, 0);
});

test("requires a key and rejects client-supplied pose or prompt", async () => {
  for (const body of [{}, { idempotencyKey: "" }, { idempotencyKey: "key", pose: {} }, { idempotencyKey: "x".repeat(129) }]) {
    assert.equal((await request(body)).status, 400);
  }
  assert.equal(calls.length, 0);
});

test("passes only authenticated owner, source id and idempotency key; dispatches once", async () => {
  const res = await request({ idempotencyKey: "abc" });
  assert.equal(res.status, 202);
  assert.deepEqual(calls, [
    ["enqueue_quality_retry", { p_owner: "owner", p_generation_id: sourceId, p_idempotency_key: "abc" }],
    ["enqueue", { generationId: retryId }],
  ]);
});

test("duplicate request with an already started job does not dispatch again", async () => {
  jobStatus = "done";
  const res = await request({ idempotencyKey: "abc" });
  assert.equal(res.status, 202);
  assert.equal(calls.length, 1);
});

test("historical three-person poses cannot bypass the current two-person limit", async () => {
  sourcePose = { figures: [{ id: "f1" }, { id: "f2" }, { id: "f3" }] };
  assert.equal((await request({ idempotencyKey: "abc" })).status, 400);
  assert.equal(calls.length, 0);
});

test("two-person and legacy poses remain retryable", async () => {
  for (const pose of [{ figures: [{ id: "f1" }, { id: "f2" }] }, { bones: {} }]) {
    sourcePose = pose;
    assert.equal((await request({ idempotencyKey: "abc" })).status, 202);
  }
});

test("maps policy errors without exposing DB details", async () => {
  for (const code of ["RETRY_NOT_FOUND", "RETRY_SOURCE_NOT_DONE", "RETRY_LIMIT_REACHED", "RETRY_INPUT_CHANGED", "RETRY_SNAPSHOT_UNAVAILABLE", "GENERATION_IN_PROGRESS", "IDEMPOTENCY_TARGET_DELETED", "IDEMPOTENCY_KEY_CONFLICT"]) {
    rpcResult = { error: { message: code } };
    const res = await request({ idempotencyKey: "abc" });
    assert.equal(res.status, code === "RETRY_NOT_FOUND" ? 404 : 409);
    assert.equal((await res.json()).code, code);
  }
});
