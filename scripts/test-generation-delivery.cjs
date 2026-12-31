/* eslint-disable @typescript-eslint/no-require-imports */
// Sprint J (0023): execution lease, result recovery, outbox publishing and failure callbacks.
//   node --test scripts/test-generation-delivery.cjs
// QStash, Supabase, storage and the provider are stubbed; nothing leaves the process. The SQL
// rules themselves are checked by supabase/bootstrap/0023_generation_delivery_verify.sql.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test, beforeEach } = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } },
).outputText, filename);

const generationId = "11111111-2222-4333-8444-555555555555";
const exec = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const bytes = new Uint8Array([1, 2, 3]);
const sha = require("node:crypto").createHash("sha256").update(bytes).digest("hex");
const output = { model: "m", prompt: "p", bytes: 3, sha256: sha };

// One mutable world per test.
let w;
beforeEach(() => {
  w = {
    log: [],                    // ordered side effects
    rpc: {},                    // name -> (params) => data | throws
    rpcErrors: {},              // name -> error returned by the client
    published: [], publishImpl: null,
    objects: new Map(),         // result path -> bytes
    readError: false,
    uploadError: false, uploadStores: true,
    providerImpl: async () => {},
    markDoneError: null, markFailedError: null,
    signatureValid: true, verifyUrls: [],
    user: { id: "owner" }, demo: false, jobStatus: "queued",
  };
  w.rpc.claim_generation_execution = () => [{ outcome: "claimed", execution_id: exec, result_path: null, output: null }];
  w.rpc.begin_generation_submission = () => true;
  w.rpc.reserve_generation_result = () => true;
  w.rpc.confirm_generation_result = () => "stored";
  w.rpc.release_generation_result = () => true;
  w.rpc.release_generation_execution = () => true;
  w.rpc.generation_recovery_candidates = () => [];
  w.rpc.claim_generation_publish = () => [];
  w.rpc.finish_generation_publish = () => true;
  w.rpc.retry_generation_publish = () => "retry";
  w.rpc.record_generation_delivery_failure = () => "matched";
  w.rpc.enqueue_generation_for_publish = () => generationId;
  w.rpc.enqueue_metered_generation = () => generationId;
  w.rpc.enqueue_quality_retry_for_publish = () => generationId;
  w.rpc.enqueue_quality_retry = () => generationId;
});

const names = () => w.log.map((entry) => entry[0]);
const count = (name) => names().filter((entry) => entry === name).length;
const find = (name) => w.log.filter((entry) => entry[0] === name).map((entry) => entry[1]);

const db = {
  rpc: async (name, params) => {
    w.log.push([name, params]);
    if (w.rpcErrors[name]) return { data: null, error: w.rpcErrors[name] };
    if (!(name in w.rpc)) throw new Error(`unexpected rpc ${name}`);
    return { data: w.rpc[name](params), error: null };
  },
  from: () => ({
    select() { return this; }, eq() { return this; }, is() { return this; },
    in() { return Promise.resolve({ data: [{ id: "char", owner: w.user.id }], error: null }); },
    async maybeSingle() { return { data: { pose: {}, render_path: "char/unique.png", status: w.jobStatus }, error: null }; },
    async single() { return { data: { status: w.jobStatus }, error: null }; },
  }),
};

// Stands in for lib/generation/run.ts: same checkpoints, in the same order, around a fake provider.
async function fakeRunGeneration(id, hooks = {}) {
  w.log.push(["prepare", id]);
  if (w.prepareError) throw w.prepareError;
  await hooks.beforeSubmit?.();
  w.log.push(["provider", id]);
  await w.providerImpl();
  const resultPath = "char/result.png";
  await hooks.beforeStore?.({ resultPath, model: "m", prompt: "p", bytes });
  w.log.push(["upload", resultPath]);
  if (!w.uploadError || w.uploadStores) w.objects.set(resultPath, bytes);
  if (w.uploadError && !(await hooks.storeFailed?.(resultPath))) throw new Error("Image upload failed");
  await hooks.afterStore?.(resultPath);
  return { resultPath, model: "m", prompt: "p", audit: { provider: "openai", model: "m", requestId: null, durationMs: 1, usage: null } };
}

const REAL = new Set(["@/lib/jobs/qstash", "@/lib/jobs/execution", "@/lib/jobs/leased-run", "@/lib/jobs/publish", "@/lib/jobs/dispatch",
  "@/lib/server/log", "@/lib/ui/friendly-error", "@/lib/legal/agreements", "@/lib/characters/concept-job"]);
const zod = require("zod");
const mocks = {
    "@upstash/qstash": {
      Client: class { async publishJSON(request) {
        w.published.push(request);
        if (w.publishImpl) return w.publishImpl(request);
        return { messageId: `msg-${w.published.length}` };
      } },
      Receiver: class { async verify(request) { w.verifyUrls.push(request.url); if (!w.signatureValid) throw new Error("bad"); return true; } },
    },
    "next/server": { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) }, after: () => {} },
    "@/lib/supabase/server": { serverSupabase: () => db, RESULT_BUCKET: "results", REF_BUCKET: "refs" },
    "@/lib/supabase/session": { getSessionUser: async () => w.user && { user_metadata: { agreements: { age14: true, terms: true, privacy: true } }, ...w.user } },
    "@/lib/generation/finalize": {
      markProcessing: async (id) => { w.log.push(["legacy-claim", id]); return true; },
      markDone: async (id, out) => { if (w.markDoneError) throw w.markDoneError; w.log.push(["done", { id, resultPath: out.resultPath, model: out.model, prompt: out.prompt }]); },
      markFailed: async (...call) => { if (w.markFailedError) throw w.markFailedError; w.log.push(["failed", call]); },
    },
    "@/lib/generation/run": { runGeneration: fakeRunGeneration },
    "@/lib/generation/provider-audit": { recordProviderAudit: async (id) => { w.log.push(["audit", id]); } },
    "@/lib/server/result-feedback": { recordGenerationRag: async () => {} },
    "@/lib/storage/images": {
      readImage: async (_bucket, key) => {
        if (w.readError) throw new Error("Image mapping lookup failed");
        return w.objects.has(key) ? new Response(w.objects.get(key)) : new Response(null, { status: 404 });
      },
      removeImages: async (_bucket, paths) => { w.log.push(["remove", paths]); for (const key of paths) w.objects.delete(key); return { error: null }; },
      uploadImage: async () => ({ error: null }),
    },
    "@/lib/demo": { isDemoMode: async () => w.demo },
    "@/lib/jobs/demo": { demoQueue: { enqueue: async (job) => { w.log.push(["demo-queue", job]); } } },
    "@/lib/analytics/server": { trackServer: () => {} },
    "@/lib/providers": { adapters: { openai: {} } },
    "@/lib/providers/types": { GENERATION_PROVIDER: "openai", isActiveProvider: (value) => value === "openai" },
    "@/types/pose": { MAX_FIGURES: 2, figureLayoutSchema: zod.z.any(), parsePoseState: () => ({}) },
    "@/types/character": { characterMetaSchema: { parse: () => ({}) } },
    "@/lib/server/work-genre": { followSourceSchema: { safeParse: () => ({ success: false }) }, recordFollow: async () => {} },
    "@/lib/server/character-access": { sharedCharacters: async () => [] },
    "@/lib/generation/drawing-style": { drawingStylePaths: async () => null },
    "@/lib/generation/figures": { characterIdsFromPose: () => ["char"], unassignedFigureIds: () => [] },
    "@/lib/utils": { dataUrlToBuffer: () => ({ mime: "image/png", buffer: Buffer.from("x") }) },
    nanoid: { nanoid: () => "unique" },
};
const load = Module._load;
Module._load = function (name, ...args) {
  if (REAL.has(name)) return require(path.join(__dirname, "..", `${name.slice(2)}.ts`));
  return Object.hasOwn(mocks, name) ? mocks[name] : load.call(this, name, ...args);
};

const qstash = require("../lib/jobs/qstash.ts");
const leased = require("../lib/jobs/leased-run.ts");
const publisher = require("../lib/jobs/publish.ts");
const { DISPATCH_FAILED_MESSAGE } = require("../lib/jobs/dispatch.ts");
const runRoute = require("../app/api/jobs/run/route.ts");
const publishRoute = require("../app/api/jobs/publish/route.ts");
const failedRoute = require("../app/api/jobs/failed/route.ts");
const retryRoute = require("../app/api/generations/[id]/retry/route.ts");
const generateRoute = require("../app/api/generate/route.ts");
const { friendlyGenerationFailure, FRIENDLY } = require("../lib/ui/friendly-error.ts");

const baseEnv = { APP_URL: "https://app.example", QSTASH_TOKEN: "t", QSTASH_CURRENT_SIGNING_KEY: "c", QSTASH_NEXT_SIGNING_KEY: "n" };
const LEASE = { ...baseEnv, GENERATION_EXECUTION_LEASE: "true", GENERATION_OUTBOX_PUBLISH: "" };
const OUTBOX = { ...baseEnv, GENERATION_EXECUTION_LEASE: "true", GENERATION_OUTBOX_PUBLISH: "true" };
const OFF = { ...baseEnv, GENERATION_EXECUTION_LEASE: "", GENERATION_OUTBOX_PUBLISH: "" };
async function withEnv(values, fn) {
  const saved = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  const { error, warn, info } = console;
  console.error = console.warn = console.info = () => {};
  try { return await fn(); } finally {
    Object.assign(console, { error, warn, info });
    for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}
const signed = (body, headers = {}) => ({
  text: async () => body, json: async () => JSON.parse(body),
  headers: new Headers({ "upstash-signature": "sig", ...headers }), nextUrl: { origin: "http://internal.example" },
});
const deliver = (retried = 0, env = LEASE) =>
  withEnv(env, () => runRoute.POST(signed(JSON.stringify({ generationId }), { "upstash-retried": String(retried) })));
const claimIs = (outcome, extra = {}) => { w.rpc.claim_generation_execution = () => [{ outcome, execution_id: null, result_path: null, output: null, ...extra }]; };

// ---- switches -------------------------------------------------------------------------------

test("both switches are off by default, and outbox publishing needs the execution lease", () => {
  assert.equal(qstash.executionLeaseEnabled({}), false);
  assert.equal(qstash.outboxPublishEnabled({ GENERATION_OUTBOX_PUBLISH: "true" }), false);
  assert.equal(qstash.outboxPublishEnabled({ GENERATION_EXECUTION_LEASE: "true", GENERATION_OUTBOX_PUBLISH: "true" }), true);
});

test("with the lease off a delivery keeps the previous path and calls none of the 0023 functions", async () => {
  const response = await deliver(0, OFF);
  assert.equal(response.status, 200);
  assert.deepEqual(names(), ["legacy-claim", "prepare", "provider", "upload", "done", "audit"]);
});

// ---- Q4: one active execution, one paid request ---------------------------------------------

test("a claimed delivery commits each checkpoint before the step it guards, then completes", async () => {
  const response = await deliver();
  assert.deepEqual(response, { status: 200, body: { ok: true } });
  assert.deepEqual(names(), ["claim_generation_execution", "prepare", "begin_generation_submission", "provider",
    "reserve_generation_result", "upload", "confirm_generation_result", "done", "audit"]);
  assert.deepEqual(find("reserve_generation_result")[0], {
    p_generation: generationId, p_execution: exec, p_path: "char/result.png", p_output: output, p_lease_seconds: 300,
  });
  assert.equal(find("claim_generation_execution")[0].p_adopt_legacy, false);
});

test("a redelivery while the first execution is alive does nothing: no second paid request", async () => {
  claimIs("active");
  const response = await deliver(1);
  assert.deepEqual(response, { status: 200, body: { ok: true, skipped: true, outcome: "active" } });
  assert.deepEqual(names(), ["claim_generation_execution"]);
  assert.equal(find("claim_generation_execution")[0].p_adopt_legacy, true, "only a queue retry may adopt a pre-0023 claim");
});

test("finished, missing and demo jobs are acknowledged without running", async () => {
  for (const outcome of ["finished", "missing", "blocked"]) {
    w.log = [];
    claimIs(outcome);
    assert.deepEqual((await deliver()).body, { ok: true, skipped: true, outcome });
    assert.equal(count("provider"), 0);
  }
});

test("an execution that lost the job before submitting sends no paid request and ends nothing", async () => {
  w.rpc.begin_generation_submission = () => false;
  const response = await deliver();
  assert.deepEqual(response, { status: 200, body: { ok: true, skipped: true, outcome: "lost" } });
  assert.equal(count("provider"), 0);
  assert.equal(count("failed"), 0);
});

test("a failure before the paid request releases the job and asks the queue to retry", async () => {
  w.prepareError = new Error("render download failed");
  const response = await deliver(0);
  assert.equal(response.status, 500);
  assert.deepEqual(find("release_generation_execution"), [{ p_generation: generationId, p_execution: exec }]);
  assert.equal(count("failed"), 0);
  assert.equal(count("provider"), 0);
});

test("the same failure on the final attempt fails the job once, with the execution id", async () => {
  w.prepareError = new Error("render download failed");
  const response = await deliver(1);
  assert.deepEqual(response, { status: 200, body: { ok: false, failed: true } });
  assert.deepEqual(find("failed"), [[generationId, "render download failed", false, exec]]);
  assert.equal(count("release_generation_execution"), 0);
});

test("a provider failure after submission is final on the first attempt: the delivery is not repeated", async () => {
  w.providerImpl = async () => { throw new Error("provider timeout"); };
  const response = await deliver(0);
  assert.equal(response.status, 200, "2xx so the queue does not deliver again");
  assert.deepEqual(find("failed"), [[generationId, "provider timeout", false, exec]]);
  assert.equal(count("release_generation_execution"), 0);
  assert.equal(count("provider"), 1);
});

test("if the failure cannot be recorded the delivery answers 5xx", async () => {
  w.providerImpl = async () => { throw new Error("provider timeout"); };
  w.markFailedError = new Error("db down");
  assert.equal((await deliver(1)).status, 500);
});

test("an ended lease after submission is uncertain: failed with its execution id, never sent again", async () => {
  claimIs("uncertain", { execution_id: exec });
  const response = await deliver(1);
  assert.deepEqual(response, { status: 200, body: { ok: true, outcome: "failed_uncertain" } });
  assert.deepEqual(find("failed"), [[generationId, leased.UNCERTAIN_MESSAGE, false, exec]]);
  assert.equal(count("provider"), 0);
  assert.equal(friendlyGenerationFailure(leased.UNCERTAIN_MESSAGE), FRIENDLY.timedOut);
});

test("a failed claim answers 5xx and touches nothing", async () => {
  w.rpcErrors.claim_generation_execution = { message: "db down" };
  assert.equal((await deliver()).status, 500);
  assert.deepEqual(names(), ["claim_generation_execution"]);
});

// ---- Q5: stored results are recovered, incomplete objects are discarded ---------------------

test("a stored result whose completion failed is completed on redelivery without a paid request", async () => {
  w.markDoneError = new Error("db down");
  assert.equal((await deliver(0)).status, 500, "the stored result is recorded, so the queue may deliver again");
  assert.equal(count("confirm_generation_result"), 1);
  assert.equal(count("failed"), 0);

  w.markDoneError = null; w.log = [];
  claimIs("recover", { execution_id: exec, result_path: "char/result.png", output });
  const response = await deliver(1);
  assert.deepEqual(response, { status: 200, body: { ok: true, outcome: "recovered" } });
  assert.deepEqual(find("done"), [{ id: generationId, resultPath: "char/result.png", model: "m", prompt: "p" }]);
  assert.equal(count("provider"), 0);
  assert.equal(count("remove"), 0);
});

test("recovery of a missing or different object releases the reservation, discards it and fails the job", async () => {
  for (const stored of [null, new Uint8Array([9, 9, 9])]) {
    w.log = []; w.objects.clear();
    if (stored) w.objects.set("char/result.png", stored);
    claimIs("recover", { execution_id: exec, result_path: "char/result.png", output });
    const response = await deliver(1);
    assert.deepEqual(response.body, { ok: true, outcome: "failed_store" });
    assert.deepEqual(names(), ["claim_generation_execution", "release_generation_result", "remove", "failed"]);
    assert.deepEqual(find("failed"), [[generationId, leased.STORE_FAILED_MESSAGE, false, exec]]);
    assert.equal(count("done"), 0);
  }
});

test("when storage cannot be read the result is neither completed nor failed, and recovery is retried", async () => {
  w.readError = true;
  claimIs("recover", { execution_id: exec, result_path: "char/result.png", output });
  const response = await deliver(1);
  assert.equal(response.status, 500);
  assert.deepEqual(names(), ["claim_generation_execution"]);
});

test("recovery that finds the reservation already released does not fail or delete anything", async () => {
  w.rpc.release_generation_result = () => false;
  claimIs("recover", { execution_id: exec, result_path: "char/result.png", output });
  await deliver(1);
  assert.equal(count("failed"), 0);
  assert.equal(count("remove"), 0);
});

test("an upload error that hid a stored object still completes; a confirmed one releases and fails", async () => {
  w.uploadError = true; w.uploadStores = true;
  assert.deepEqual((await deliver()).body, { ok: true });
  assert.equal(count("release_generation_result"), 0);

  w.log = []; w.objects.clear(); w.uploadStores = false;
  const response = await deliver(0);
  assert.deepEqual(response, { status: 200, body: { ok: false, failed: true } });
  assert.deepEqual(names().slice(-3), ["upload", "release_generation_result", "failed"]);
  assert.deepEqual(find("failed")[0].slice(2), [false, exec]);
  assert.equal(count("done"), 0);
});

test("a late execution whose job ended meanwhile removes its object and completes nothing", async () => {
  w.rpc.confirm_generation_result = () => "stale";
  const response = await deliver();
  assert.deepEqual(response, { status: 200, body: { ok: true, skipped: true, outcome: "lost" } });
  assert.deepEqual(find("remove"), [["char/result.png"]]);
  assert.equal(count("done"), 0);
  assert.equal(count("failed"), 0);
});

test("a database error while reserving leaves the job to recovery instead of failing it", async () => {
  w.rpcErrors.reserve_generation_result = { message: "db down" };
  const first = await deliver(1);
  assert.equal(first.status, 200, "no reservation exists yet, so the job is failed normally");
  assert.equal(count("failed"), 1);

  w.log = []; delete w.rpcErrors.reserve_generation_result;
  w.rpcErrors.confirm_generation_result = { message: "db down" };
  const second = await deliver(1);
  assert.equal(second.status, 500, "a reservation exists: only recovery may settle it");
  assert.equal(count("failed"), 0);
});

// ---- periodic sweep --------------------------------------------------------------------------

test("the sweep settles each stalled execution without a paid request; one failure does not stop the rest", async () => {
  w.rpc.generation_recovery_candidates = () => [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  w.objects.set("char/a.png", bytes);
  w.rpc.claim_generation_execution = ({ p_generation, p_recover_only }) => {
    assert.equal(p_recover_only, true);
    if (p_generation === "a") return [{ outcome: "recover", execution_id: exec, result_path: "char/a.png", output }];
    if (p_generation === "b") throw new Error("db down");
    if (p_generation === "c") return [{ outcome: "uncertain", execution_id: exec, result_path: null, output: null }];
    return [{ outcome: "released", execution_id: null, result_path: null, output: null }];
  };
  const summary = await withEnv(LEASE, () => leased.recoverStalledExecutions());
  assert.deepEqual(summary, { checked: 4, failures: 1, outcomes: { recovered: 1, failed_uncertain: 1, released: 1 } });
  assert.equal(count("provider"), 0);
  assert.deepEqual(find("failed"), [["c", leased.UNCERTAIN_MESSAGE, false, exec]]);
});

// ---- Q3, Q7: outbox publishing ---------------------------------------------------------------

const lease = (round = 0, attempts = 1) => ({ outbox_id: "o1", generation_id: generationId, lease_token: "tok", publish_round: round, attempts });

test("a leased job is published once with its round's deduplication key and failure callback, then marked sent", async () => {
  w.rpc.claim_generation_publish = () => [lease(0)];
  const summary = await withEnv(OUTBOX, () => publisher.publishDueGenerations("https://app.example", { limit: 10 }));
  assert.deepEqual(summary, { published: 1, deferred: 0, failed: 0 });
  assert.deepEqual(w.published, [{
    url: "https://app.example/api/jobs/run", body: { generationId }, retries: 3, retryDelay: "10000 * pow(3, retried)", timeout: "15m",
    deduplicationId: `generation-${generationId}`, failureCallback: "https://app.example/api/jobs/failed",
  }]);
  assert.deepEqual(find("finish_generation_publish"), [{ p_outbox: "o1", p_token: "tok", p_message_id: "msg-1", p_delivery_seconds: 300 }]);
});

test("a job whose delivery window ended is published as a new round, not deduplicated away", async () => {
  w.rpc.claim_generation_publish = () => [lease(2, 3)];
  await withEnv(OUTBOX, () => publisher.publishDueGenerations("https://app.example"));
  assert.equal(w.published[0].deduplicationId, `generation-${generationId}-r2`);
});

test("nothing leased means nothing published: legacy and demo rows never reach the queue", async () => {
  const summary = await withEnv(OUTBOX, () => publisher.publishDueGenerations("https://app.example"));
  assert.deepEqual(summary, { published: 0, deferred: 0, failed: 0 });
  assert.equal(w.published.length, 0);
});

test("a publish error keeps the job queued for a later attempt and does not fail or refund it", async () => {
  w.rpc.claim_generation_publish = () => [lease(0)];
  w.publishImpl = async () => { throw Object.assign(new Error("secret detail"), { status: 503 }); };
  const summary = await withEnv(OUTBOX, () => publisher.publishDueGenerations("https://app.example"));
  assert.deepEqual(summary, { published: 0, deferred: 1, failed: 0 });
  assert.deepEqual(find("retry_generation_publish"), [{ p_outbox: "o1", p_token: "tok", p_error: "queue_unavailable", p_retry_seconds: 30 }]);
  assert.equal(count("failed"), 0);
  assert.equal(count("finish_generation_publish"), 0);
});

test("publish retries back off exponentially and stay within the 20 minute reaper", async () => {
  const waits = [1, 2, 3, 4, 5].map(publisher.publishRetrySeconds);
  assert.deepEqual(waits, [30, 60, 120, 240, 480]);
  assert.ok(waits.reduce((sum, wait) => sum + wait, 0) < 20 * 60);
  w.rpc.claim_generation_publish = () => [lease(0, 4)];
  w.publishImpl = async () => { throw new Error("down"); };
  await withEnv(OUTBOX, () => publisher.publishDueGenerations("https://app.example"));
  assert.equal(find("retry_generation_publish")[0].p_retry_seconds, 240);
});

test("the queue gives up on a message before its delivery window ends", () => {
  const delay = new Function("retried", "pow", `return ${qstash.QSTASH_OUTBOX_RETRY_DELAY}`);
  const total = Array.from({ length: qstash.QSTASH_OUTBOX_RETRIES }, (_, n) => delay(n, Math.pow) / 1000).reduce((a, b) => a + b, 0);
  assert.equal(total, 130);
  assert.ok(total < publisher.DELIVERY_WINDOW_SECONDS);
});

test("429 from the queue is classed as rate limited and deferred, not treated as a failed job", async () => {
  w.rpc.claim_generation_publish = () => [lease(0)];
  w.publishImpl = async () => { throw Object.assign(new Error("too many"), { status: 429 }); };
  await withEnv(OUTBOX, () => publisher.publishDueGenerations("https://app.example"));
  assert.equal(find("retry_generation_publish")[0].p_error, "rate_limited");
  assert.equal(count("failed"), 0);
});

test("only exhausted publish attempts end the job, through the atomic failure", async () => {
  w.rpc.claim_generation_publish = () => [lease(0, 6)];
  w.rpc.retry_generation_publish = () => "exhausted";
  w.publishImpl = async () => { throw new Error("down"); };
  const summary = await withEnv(OUTBOX, () => publisher.publishDueGenerations("https://app.example"));
  assert.deepEqual(summary, { published: 0, deferred: 0, failed: 1 });
  assert.deepEqual(find("failed"), [[generationId, DISPATCH_FAILED_MESSAGE]]);
});

test("a lost publish response (sent not recorded) leaves the row pending for the same round", async () => {
  w.rpc.claim_generation_publish = () => [lease(0)];
  w.rpc.finish_generation_publish = () => false;
  const summary = await withEnv(OUTBOX, () => publisher.publishDueGenerations("https://app.example"));
  assert.deepEqual(summary, { published: 0, deferred: 1, failed: 0 });
  assert.equal(count("failed"), 0);
});

// ---- accept routes ---------------------------------------------------------------------------

const retryRequest = () => retryRoute.POST({ json: async () => ({ idempotencyKey: "key" }), nextUrl: { origin: "http://internal.example" } },
  { params: Promise.resolve({ id: generationId }) });
const generateRequest = () => generateRoute.POST({
  json: async () => ({ provider: "openai", poseRenderDataUrl: "data:image/png;base64,eA==", idempotencyKey: "key" }),
  nextUrl: { origin: "http://internal.example" },
});

test("with outbox publishing off the accept routes call the previous functions", async () => {
  await withEnv(OFF, retryRequest);
  assert.equal(count("enqueue_quality_retry"), 1);
  assert.equal(count("enqueue_quality_retry_for_publish"), 0);
  w.log = [];
  const response = await withEnv(OFF, generateRequest);
  assert.equal(response.status, 202);
  assert.equal(count("enqueue_metered_generation"), 1);
  assert.equal(count("claim_generation_publish"), 0);
});

test("a quality retry is accepted with its publish mode and published through the outbox lease", async () => {
  w.rpc.claim_generation_publish = () => [lease(0)];
  const response = await withEnv(OUTBOX, retryRequest);
  assert.equal(response.status, 202);
  assert.deepEqual(find("enqueue_quality_retry_for_publish"), [{ p_owner: "owner", p_generation_id: generationId, p_idempotency_key: "key", p_demo: false }]);
  assert.deepEqual(find("claim_generation_publish"), [{ p_generation: generationId, p_limit: 1, p_lease_seconds: 60 }]);
  assert.equal(w.published.length, 1);
});

test("a repeated request for a job that is already leased or sent publishes nothing", async () => {
  const response = await withEnv(OUTBOX, retryRequest);
  assert.equal(response.status, 202);
  assert.equal(w.published.length, 0);
});

test("a generation whose first publish fails is still accepted: no 503, no failure, no refund", async () => {
  w.rpc.claim_generation_publish = () => [lease(0)];
  w.publishImpl = async () => { throw new Error("queue down"); };
  const response = await withEnv(OUTBOX, generateRequest);
  assert.deepEqual(response, { status: 202, body: { generationId, status: "queued" } });
  assert.equal(count("enqueue_generation_for_publish"), 1);
  assert.equal(find("enqueue_generation_for_publish")[0].p_unlimited, false);
  assert.equal(count("failed"), 0);
  assert.equal(count("retry_generation_publish"), 1);

  w.log = []; w.rpcErrors.claim_generation_publish = { message: "db down" };
  assert.equal((await withEnv(OUTBOX, generateRequest)).status, 202, "the periodic publisher picks the committed job up");
});

test("a demo job is armed as demo and never published to the queue", async () => {
  w.demo = true;
  const response = await withEnv(OUTBOX, generateRequest);
  assert.equal(response.status, 202);
  assert.equal(find("enqueue_generation_for_publish")[0].p_unlimited, true);
  assert.equal(count("claim_generation_publish"), 0);
  assert.equal(w.published.length, 0);
  assert.equal(count("demo-queue"), 1);

  w.log = [];
  await withEnv(OUTBOX, retryRequest);
  assert.equal(find("enqueue_quality_retry_for_publish")[0].p_demo, true);
  assert.equal(w.published.length, 0);
});

// ---- periodic publisher route ----------------------------------------------------------------

test("the publisher route needs a QStash signature for its own URL", async () => {
  w.signatureValid = false;
  assert.equal((await withEnv(OUTBOX, () => publishRoute.POST(signed("{}")))).status, 401);
  assert.equal(w.verifyUrls.at(-1), "https://app.example/api/jobs/publish");
  assert.deepEqual(names(), []);
  const unsigned = await withEnv(OUTBOX, () => publishRoute.POST({ ...signed("{}"), headers: new Headers() }));
  assert.equal(unsigned.status, 401);
});

test("with the switches off the publisher route does nothing", async () => {
  const response = await withEnv(OFF, () => publishRoute.POST(signed("{}")));
  assert.deepEqual(response, { status: 200, body: { ok: true, skipped: "disabled" } });
  assert.deepEqual(names(), []);
});

test("with only the lease on it sweeps but does not publish", async () => {
  const response = await withEnv(LEASE, () => publishRoute.POST(signed("{}")));
  assert.equal(response.status, 200);
  assert.deepEqual(names(), ["generation_recovery_candidates"]);
  assert.equal(response.body.publish, null);
});

test("a failing sweep does not stop publishing, and the route asks to be called again", async () => {
  w.rpcErrors.generation_recovery_candidates = { message: "db down" };
  w.rpc.claim_generation_publish = () => [lease(0)];
  const response = await withEnv(OUTBOX, () => publishRoute.POST(signed("{}")));
  assert.equal(response.status, 500);
  assert.deepEqual(response.body.publish, { published: 1, deferred: 0, failed: 0 });
  assert.ok(!JSON.stringify(response.body).includes("db down"));
});

// ---- Q6: failure callback --------------------------------------------------------------------

const callback = (body) => withEnv(OUTBOX, () => failedRoute.POST(signed(typeof body === "string" ? body : JSON.stringify(body))));

test("a failure callback is verified against its own URL before anything is read", async () => {
  w.signatureValid = false;
  assert.equal((await callback({ sourceMessageId: "msg-1" })).status, 401);
  assert.equal(w.verifyUrls.at(-1), "https://app.example/api/jobs/failed");
  assert.deepEqual(names(), []);
});

test("it records only the message ids and never fails or refunds the job", async () => {
  const response = await callback({
    sourceMessageId: "msg-1", dlqId: "dlq-1", status: 500, sourceBody: "c2VjcmV0", sourceHeader: { Authorization: ["secret"] }, body: "c2VjcmV0",
  });
  assert.deepEqual(response, { status: 200, body: { ok: true, outcome: "matched" } });
  assert.deepEqual(w.log, [["record_generation_delivery_failure", { p_message_id: "msg-1", p_dlq_id: "dlq-1" }]]);
});

test("duplicate and unknown callbacks are acknowledged with what the database decided", async () => {
  w.rpc.record_generation_delivery_failure = () => "duplicate";
  assert.deepEqual((await callback({ sourceMessageId: "msg-1" })).body, { ok: true, outcome: "duplicate" });
  w.rpc.record_generation_delivery_failure = () => "unknown";
  assert.deepEqual((await callback({ sourceMessageId: "msg-x" })).body, { ok: true, outcome: "unknown" });
  assert.equal(count("failed"), 0);
});

test("a malformed callback is acknowledged; an unrecorded one asks for a retry", async () => {
  assert.equal((await callback("not json")).status, 200);
  assert.equal((await callback({ dlqId: "only" })).status, 200);
  assert.deepEqual(names(), []);
  w.rpcErrors.record_generation_delivery_failure = { message: "db down" };
  const response = await callback({ sourceMessageId: "msg-1" });
  assert.equal(response.status, 500);
  assert.ok(!JSON.stringify(response.body).includes("db down"));
});

// ---- migration shape -------------------------------------------------------------------------

test("0023 is additive, guarded by 0022 and service-role only", () => {
  const sql = fs.readFileSync(path.join(__dirname, "../supabase/bootstrap/0023_generation_delivery.sql"), "utf8");
  assert.match(sql, /^begin;/m);
  assert.match(sql, /commit;\s*$/);
  assert.match(sql, /REQUIRES_0022/);
  assert.doesNotMatch(sql, /\bdrop\s|\bdelete\s+from\b|\btruncate\b|create or replace/i);
  assert.doesNotMatch(sql, /credit_refund|fail_generation_atomic\(/, "ending and refunding stay with 0022");
  const functions = [...sql.matchAll(/create function public\.(\w+)\(/g)].map((match) => match[1]);
  assert.equal(functions.length, 14);
  for (const name of functions) {
    assert.match(sql, new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated;`), name);
    assert.match(sql, new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to service_role;`), name);
  }
  assert.equal((sql.match(/security definer set search_path = ''/g) ?? []).length, functions.length);
  const verify = fs.readFileSync(path.join(__dirname, "../supabase/bootstrap/0023_generation_delivery_verify.sql"), "utf8");
  assert.match(verify, /^begin;/m);
  assert.match(verify, /VERIFY_OK/);
  assert.match(verify, /rollback;\s*$/);
});
