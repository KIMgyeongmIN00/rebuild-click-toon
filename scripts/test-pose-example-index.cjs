/* eslint-disable @typescript-eslint/no-require-imports */
// Pose example accumulation (0020, lib/rag/pose-example-index.ts, app/api/jobs/pose-example).
// No network and no paid calls: Supabase, QStash and OpenAI are stubs. The SQL itself is checked by
// supabase/bootstrap/0020_pose_examples_verify.sql against a real database.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const { test, beforeEach } = require("node:test");
const ts = require("typescript");

const repo = path.resolve(__dirname, "..");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText, filename);

const JOB = "0b7a1b0e-1111-4111-8111-111111111111";
const IMAGE_JOB = "0b7a1b0e-6666-4666-8666-666666666666";
const GEN = "0b7a1b0e-2222-4222-8222-222222222222";
const OWNER = "0b7a1b0e-3333-4333-8333-333333333333";
const LEASE = "0b7a1b0e-4444-4444-8444-444444444444";
const VECTOR = Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0));

function crc32(bytes) {
  let c = ~0;
  for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return (~c) >>> 0;
}
function chunk(type, data = Buffer.alloc(0)) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 0);
  return Buffer.concat([head, data, crc]);
}
function png() {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1024, 0); ihdr.writeUInt32BE(1536, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", Buffer.from("pixels")), chunk("IEND")]);
}

let state;
let signed = true;
function reset(scene) {
  state = {
    rpc: [], logs: [], infos: [], after: [], published: [], publishedImage: [], embeddings: [], analysis: [], events: [],
    claim: { claim_outcome: "claimed", claim_lease: LEASE, claim_generation: GEN, claim_attempt: 1 },
    claimError: null,
    job: { summary_version: 1, embedding_model: "text-embedding-3-small" },
    generation: { id: GEN, owner: OWNER, kind: "pose", status: "done", model: "gpt-image-2", result_path: "fixture/result.png", pose: scene },
    known: [], knownError: null, auditError: null, embedError: null,
    store: { store_outcome: "stored", stored: 1, duplicates: 0 }, storeError: null, finishError: null,
    dispatch: { data: [], error: null }, imageDispatch: { data: [], error: null },
  };
}

function query(table) {
  const result = () => {
    if (table === "pose_example_jobs") return { data: state.job, error: null };
    if (table === "generations") return { data: state.generation, error: null };
    if (table === "pose_examples") return { data: state.known, error: state.knownError };
    if (table === "ai_call_events") return { data: [], error: state.auditError };
    throw new Error(`unexpected table ${table}`);
  };
  const builder = {
    select() { return builder; }, eq() { return builder; }, in() { return builder; }, limit() { return builder; },
    maybeSingle: async () => result(),
    then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
  };
  return builder;
}
function rpcResult(name, args) {
  state.rpc.push([name, args]);
  if (name === "claim_pose_example_job") return { data: state.claimError ? null : [state.claim], error: state.claimError };
  if (name === "finish_pose_example_job") return { data: !state.finishError, error: state.finishError };
  if (name === "store_pose_examples") return { data: state.storeError ? null : [state.store], error: state.storeError };
  if (name === "take_pose_example_dispatch") return state.dispatch;
  if (name === "take_visual_index_dispatch") return state.imageDispatch;
  if (name === "reconcile_visual_result_embeddings") return { data: 0, error: null };
  throw new Error(`unexpected rpc ${name}`);
}
const sb = {
  from: query,
  rpc(name, args) {
    const value = rpcResult(name, args);
    return {
      maybeSingle: async () => ({ data: Array.isArray(value.data) ? value.data[0] ?? null : value.data, error: value.error }),
      then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
    };
  },
};

class FakeOpenAI {
  constructor() {
    this.responses = { create: async (body) => { state.analysis.push(body); throw new Error("no vision call expected"); } };
    this.embeddings = { create: async (body) => {
      state.embeddings.push(body);
      if (state.embedError) throw state.embedError;
      return { data: [{ embedding: VECTOR }], usage: { prompt_tokens: 50, total_tokens: 50 }, model: "text-embedding-3-small" };
    } };
  }
}

const load = Module._load;
Module._load = function (name, parent, ...rest) {
  const mocks = {
    openai: Object.assign(FakeOpenAI, { default: FakeOpenAI }),
    "next/server": {
      NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) },
      after: (callback) => { state.after.push(callback); },
    },
    "@opennextjs/cloudflare": { getCloudflareContext: () => { throw new Error("no worker context"); } },
    "@/lib/supabase/server": { serverSupabase: () => sb },
    "@/lib/server/ai-call-tracking": { trackOpenAICall: async (options, call) => { state.events.push(options); return call(); } },
    "@/lib/server/log": { logFailure: (scope, error, context) => { state.logs.push({ scope, error, context }); }, redact: (text) => text },
    "@/lib/jobs/qstash": {
      QSTASH_POSE_EXAMPLE_PATH: "/api/jobs/pose-example", QSTASH_REAP_PATH: "/api/jobs/reap", QSTASH_INDEX_PATH: "/api/jobs/index",
      qstashConfigured: () => true,
      verifyQstashRequest: async () => signed,
      publishPoseExampleJob: async (origin, jobId, stamp) => { state.published.push({ origin, jobId, stamp }); },
      publishVisualIndexJob: async (origin, jobId, stamp) => { state.publishedImage.push({ origin, jobId, stamp }); },
    },
    "@/lib/server/account-object-cleanup": { reapAccountObjects: async () => {} },
    "@/lib/analytics/generation": { trackGenerationOutcome: async () => {} },
  };
  if (name in mocks) return mocks[name];
  if (name.startsWith("@/")) {
    const base = path.join(repo, name.slice(2));
    for (const candidate of [`${base}.ts`, `${base}.tsx`]) if (fs.existsSync(candidate)) return load.call(this, candidate, parent, ...rest);
  }
  return load.call(this, name, parent, ...rest);
};

process.env.OPENAI_API_KEY = "fixture-only";
const index = require("../lib/rag/pose-example-index.ts");
const summary = require("../lib/rag/pose-example-summary.ts");
const { POSE_EXAMPLE_SEEDS } = require("../lib/pose/pose-example-seeds.ts");
const { solveSemanticPose } = require("../lib/pose/ultimate-rig-semantic-pose.ts");
const { createUltimateRigPose } = require("../lib/pose/ultimate-rig.ts");
const { DEFAULT_POSE } = require("../types/pose.ts");
const route = require("../app/api/jobs/pose-example/route.ts");
const reapRoute = require("../app/api/jobs/reap/route.ts");

const rigOf = (key) => solveSemanticPose(POSE_EXAMPLE_SEEDS.find((seed) => seed.key === key).pose, createUltimateRigPose()).pose;
// A user's own pose: the wave with the left arm lifted a little, so it is not a seed.
const ownRig = () => {
  const rig = rigOf("preset:wave");
  return { ...rig, joints: { ...rig.joints, shoulder_l: [0, 0, -0.6] } };
};
const figure = (id, ultimateRigPose, extra = {}) => ({ ...DEFAULT_POSE.figures[0], id, ultimateRigPose, ...extra });
const sceneOf = (...figures) => ({ ...DEFAULT_POSE, figures });
const ON = { enabled: true, dailyLimit: 200, concurrency: 1, maxAttempts: 3 };
const run = (config = ON) => index.processPoseExampleJob(JOB, { sb, config });
const calls = (name) => state.rpc.filter(([rpc]) => rpc === name).map(([, args]) => args);
const flush = async () => { for (const callback of state.after.splice(0)) await callback(); };
const request = (body, signature = "signed") => ({
  text: async () => JSON.stringify(body),
  headers: new Headers(signature ? { "upstash-signature": signature } : {}),
  nextUrl: { origin: "http://localhost" },
});

beforeEach(() => reset(sceneOf(figure("f1", ownRig()))));

test("the switch is the image stage's RAG_AUTO_INDEX; limits are clamped", () => {
  assert.equal(index.poseExampleIndexConfig({}).enabled, false);
  assert.equal(index.poseExampleIndexConfig({ RAG_AUTO_INDEX: "TRUE" }).enabled, false);
  assert.deepEqual(index.poseExampleIndexConfig({ RAG_AUTO_INDEX: "true" }), { enabled: true, dailyLimit: 200, concurrency: 1, maxAttempts: 3 });
  assert.deepEqual(index.poseExampleIndexConfig({ RAG_AUTO_INDEX: "true", RAG_AUTO_INDEX_POSE_DAILY_LIMIT: "999999", RAG_AUTO_INDEX_CONCURRENCY: "9", RAG_AUTO_INDEX_MAX_ATTEMPTS: "0" }),
    { enabled: true, dailyLimit: 5000, concurrency: 2, maxAttempts: 1 });
});

test("one example per usable figure: unknown rigs, the untouched rest pose and repeats are left out", () => {
  const legacy = { ...DEFAULT_POSE.figures[0], id: "f3", ultimateRigPose: undefined, bones: { spine: [0.1, 0, 0] } };
  const result = index.poseExamplesOfScene(sceneOf(figure("f1", ownRig()), figure("f2", createUltimateRigPose()), legacy));
  assert.deepEqual(result.skipped, ["rest_pose", "unknown_rig"]);
  assert.equal(result.examples.length, 1);
  assert.equal(result.examples[0].figureIndex, 0);
  assert.match(result.examples[0].summary, /^figure pose v1\. stance: upright legs; .*right arm upper: raised to the side/);
  assert.equal(index.poseExamplesOfScene(sceneOf(figure("f1", ownRig()), figure("f2", ownRig()))).skipped.join(), "duplicate");
  // A figure turned around in the workshop is the same example.
  const turned = ownRig();
  turned.joints.root = [0, Math.PI, 0];
  assert.equal(index.poseExamplesOfScene(sceneOf(figure("f1", turned))).examples[0].signature, result.examples[0].signature);
  // Unreadable or legacy flat scenes give nothing.
  assert.equal(index.poseExamplesOfScene({ bones: {}, rootPosition: [0, 0, 0] }), null);
  assert.equal(index.poseExamplesOfScene(null), null);
  assert.equal(index.poseExamplesOfScene(sceneOf(figure("f1", { rigVersion: "skinned-v3", rotationSpace: "bone-local-xyz-radians", joints: {} }))), null);
});

test("a claimed job embeds each new figure once and stores the pose values under its lease", async () => {
  reset(sceneOf(figure("f1", ownRig()), figure("f2", rigOf("preset:sit"))));
  // The sitting figure is an unchanged preset: a seed already has it.
  state.known = [{ source_kind: "seed", generation_id: null, figure_index: null, owner_id: null, pose_signature: summary.poseSignature(summary.semanticPoseOfRig(rigOf("preset:sit"))) }];
  const outcome = await run();
  assert.deepEqual(outcome, { outcome: "indexed", stored: 1, duplicates: 0 });
  assert.equal(state.embeddings.length, 1);
  assert.equal(state.analysis.length, 0);
  assert.equal(calls("claim_pose_example_job")[0].p_daily_limit, 200);
  const [stored] = calls("store_pose_examples");
  assert.equal(stored.p_owner, OWNER);
  assert.deepEqual([stored.p_summary_version, stored.p_rig_version, stored.p_contract, stored.p_model], [1, "ultimate-bony/v1", "clicktoon.rig-data-map/v1", "text-embedding-3-small"]);
  assert.equal(stored.p_examples.length, 1);
  assert.equal(stored.p_examples[0].figure_index, 0);
  assert.equal(stored.p_examples[0].embedding, JSON.stringify(VECTOR));
  assert.deepEqual(summary.parseExamplePose(stored.p_examples[0].pose), stored.p_examples[0].pose);
  assert.equal(state.embeddings[0].input, stored.p_examples[0].summary);
  assert.deepEqual(state.events.map((event) => [event.operation, event.generationId, event.input.sourceKind]), [["pose_example_index_embedding", GEN, "pose_example"]]);
  assert.equal(calls("finish_pose_example_job").length, 0);
});

test("seeds, the owner's own repeats and already stored figures make no paid call", async () => {
  const signature = summary.poseSignature(summary.semanticPoseOfRig(ownRig()));
  for (const [known, reason] of [
    [[{ source_kind: "result", generation_id: "0b7a1b0e-9999-4999-8999-999999999999", figure_index: 0, owner_id: OWNER, pose_signature: signature }], "duplicate"],
    [[{ source_kind: "result", generation_id: GEN, figure_index: 0, owner_id: OWNER, pose_signature: signature }], "already_indexed"],
  ]) {
    reset(sceneOf(figure("f1", ownRig())));
    state.known = known;
    assert.deepEqual(await run(), { outcome: "skipped", reason });
    assert.equal(state.embeddings.length, 0);
  }
  // Someone else's private example with the same pose does not block this owner's.
  reset(sceneOf(figure("f1", ownRig())));
  state.known = [{ source_kind: "result", generation_id: "0b7a1b0e-9999-4999-8999-999999999999", figure_index: 0, owner_id: "0b7a1b0e-8888-4888-8888-888888888888", pose_signature: signature }];
  assert.equal((await run()).outcome, "indexed");
  for (const [scene, reason] of [[sceneOf(figure("f1", createUltimateRigPose())), "no_usable_pose"], [{ bones: {} }, "unreadable_pose"]]) {
    reset(scene);
    assert.deepEqual(await run(), { outcome: "skipped", reason });
    assert.equal(state.embeddings.length, 0);
  }
});

test("not eligible, wrong contract, no audit ledger: no paid call", async () => {
  for (const [setup, expected] of [
    [() => { state.generation.model = "demo"; }, { outcome: "skipped", reason: "not_eligible" }],
    [() => { state.generation.kind = "concept"; }, { outcome: "skipped", reason: "not_eligible" }],
    [() => { state.generation = null; }, { outcome: "skipped", reason: "not_eligible" }],
    [() => { state.job.summary_version = 2; }, { outcome: "skipped", reason: "contract_mismatch" }],
    [() => { state.auditError = { code: "42501" }; }, { outcome: "retry", reason: "audit_unavailable" }],
    [() => { state.knownError = { code: "08006" }; }, { outcome: "retry", reason: "db_error" }],
  ]) {
    reset(sceneOf(figure("f1", ownRig())));
    setup();
    assert.deepEqual(await run(), expected);
    assert.equal(state.embeddings.length, 0);
    assert.equal(calls("finish_pose_example_job").length, 1);
  }
});

test("the pose stage and the image stage retry independently: neither repeats the other's paid call", async () => {
  // The image job of the same work fails in its vision call. Its retry lives on visual_index_jobs only.
  const { processVisualIndexJob } = require("../lib/rag/index-job.ts");
  const imageSb = {
    rpc: (name, args) => {
      state.rpc.push([name, args]);
      const value = name === "claim_visual_index_job"
        ? { data: [{ claim_outcome: "claimed", claim_lease: LEASE, claim_generation: GEN, claim_attempt: 1 }], error: null }
        : { data: true, error: null };
      return { maybeSingle: async () => ({ data: Array.isArray(value.data) ? value.data[0] : value.data, error: value.error }), then: (r, j) => Promise.resolve(value).then(r, j) };
    },
    from: (table) => {
      const data = { visual_index_jobs: { analysis_version: 1, embedding_model: "text-embedding-3-small" }, generations: state.generation,
        visual_embedding_sources: { source_path: "fixture/result.png", owner_id: OWNER }, visual_embeddings: null, ai_call_events: [] }[table];
      const builder = { select: () => builder, eq: () => builder, limit: () => builder, maybeSingle: async () => ({ data, error: null }), then: (r, j) => Promise.resolve({ data, error: null }).then(r, j) };
      return builder;
    },
  };
  const image = await processVisualIndexJob(IMAGE_JOB, {
    sb: imageSb, config: { enabled: true, dailyLimit: 5, concurrency: 1, maxAttempts: 3 },
    readImage: async () => ({ bytes: new Uint8Array(png()), revision: "results/x.png", sha256: null }),
    analyze: async () => { state.analysis.push("vision"); throw new Error("vision down"); },
  });
  assert.deepEqual(image, { outcome: "retry", reason: "analysis_error" });
  assert.equal(calls("finish_visual_index_job").length, 1);
  assert.equal(calls("claim_pose_example_job").length, 0);

  // The pose job of the same work goes ahead on its own row: one embedding, no vision call.
  const visionCalls = state.analysis.length;
  assert.equal((await run()).outcome, "indexed");
  assert.equal(state.analysis.length, visionCalls);
  assert.equal(state.embeddings.length, 1);

  // Now the pose embedding fails: only the pose row is retried; nothing calls the image stage.
  reset(sceneOf(figure("f1", ownRig())));
  state.embedError = Object.assign(new Error("provider"), { status: 503 });
  assert.deepEqual(await run(), { outcome: "retry", reason: "embedding_error" });
  assert.deepEqual(state.rpc.map(([name]) => name), ["claim_pose_example_job", "finish_pose_example_job"]);
  assert.equal(calls("finish_pose_example_job")[0].p_outcome, "retry");
  assert.equal(state.analysis.length, 0);
  // A store failure retries the pose row too.
  reset(sceneOf(figure("f1", ownRig())));
  state.storeError = { code: "08006" };
  assert.deepEqual(await run(), { outcome: "retry", reason: "store_error" });
});

test("busy, capped and finished claims, a stale work and a lost lease make no further call", async () => {
  for (const outcome of ["busy", "daily_cap", "concurrency", "finished", "exhausted"]) {
    reset(sceneOf(figure("f1", ownRig())));
    state.claim = { claim_outcome: outcome, claim_lease: null, claim_generation: null, claim_attempt: null };
    assert.deepEqual(await run(), { outcome });
    assert.equal(state.embeddings.length, 0);
  }
  reset(sceneOf(figure("f1", ownRig())));
  state.store = { store_outcome: "stale", stored: 0, duplicates: 0 };
  assert.deepEqual(await run(), { outcome: "stale" });
  reset(sceneOf(figure("f1", ownRig())));
  state.store = { store_outcome: "lease_lost", stored: 0, duplicates: 0 };
  assert.deepEqual(await run(), { outcome: "lease_lost" });
});

test("without the 0020 migration the job and the dispatcher report not_migrated quietly", async () => {
  state.claimError = { code: "PGRST202", message: "Could not find the function" };
  assert.deepEqual(await run(), { outcome: "not_migrated" });
  state.dispatch = { data: null, error: { code: "PGRST202" } };
  assert.deepEqual(await index.dispatchPoseExampleJobs({ sb, publish: async () => {}, config: ON }), { skipped: "not_migrated" });
  assert.equal(state.logs.length, 0);
  // Switched off: no DB call at all.
  reset(sceneOf(figure("f1", ownRig())));
  assert.deepEqual(await index.dispatchPoseExampleJobs({ sb, publish: async () => {}, config: { ...ON, enabled: false } }), { skipped: "disabled" });
  assert.equal(state.rpc.length, 0);
});

test("dispatch publishes due jobs and survives publish failures", async () => {
  state.dispatch = { data: [{ job_id: JOB, dispatch_stamp: 7 }, { job_id: GEN, dispatch_stamp: 8 }], error: null };
  let first = true;
  const result = await index.dispatchPoseExampleJobs({ sb, config: ON, publish: async (jobId, stamp) => {
    if (first) { first = false; throw new Error("qstash down"); }
    state.published.push({ jobId, stamp });
  } });
  assert.deepEqual(result, { published: 1, publishFailed: 1 });
  assert.deepEqual(state.published, [{ jobId: GEN, stamp: 8 }]);
});

test("the endpoint verifies the signature first, leaves jobs while off and chains the next job", async () => {
  signed = false;
  try {
    assert.equal((await route.POST(request({ jobId: JOB }, "forged"))).status, 401);
    assert.equal(state.rpc.length, 0);
  } finally { signed = true; }
  delete process.env.RAG_AUTO_INDEX;
  assert.deepEqual((await route.POST(request({ jobId: JOB }))).body, { ok: true, skipped: "disabled" });
  process.env.RAG_AUTO_INDEX = "true";
  try {
    const malformed = await route.POST(request({ jobId: JOB, ownerId: OWNER }));
    assert.equal(malformed.status, 200);
    assert.equal(state.rpc.length, 0);
    const done = await route.POST(request({ jobId: JOB }));
    assert.deepEqual(done.body, { ok: true, outcome: "indexed" });
    state.dispatch = { data: [{ job_id: GEN, dispatch_stamp: 5 }], error: null };
    await flush();
    assert.deepEqual(state.published, [{ origin: process.env.APP_URL ?? "http://localhost", jobId: GEN, stamp: 5 }]);
    reset(sceneOf(figure("f1", ownRig())));
    state.claimError = { code: "08006", message: "connection lost" };
    const failed = await route.POST(request({ jobId: JOB }));
    assert.deepEqual([failed.status, failed.body], [200, { ok: false }]);
    assert.equal(state.after.length, 0);
  } finally { delete process.env.RAG_AUTO_INDEX; }
});

test("the reaper dispatches both stages separately; one failing does not stop the other", async () => {
  const generationsQuery = {
    update() { return this; }, in() { return this; }, lt() { return this; }, is() { return this; },
    select: async () => ({ data: [], error: null }),
  };
  const originalFrom = sb.from;
  sb.from = (table) => table === "generations" ? generationsQuery : originalFrom(table);
  process.env.RAG_AUTO_INDEX = "true";
  try {
    state.imageDispatch = { data: null, error: { code: "08006" } };
    state.dispatch = { data: [{ job_id: JOB, dispatch_stamp: 3 }], error: null };
    assert.equal((await reapRoute.POST(request({}))).status, 200);
    await flush();
    assert.deepEqual(state.published.map((row) => row.jobId), [JOB]);
    reset(sceneOf(figure("f1", ownRig())));
    state.imageDispatch = { data: [{ job_id: IMAGE_JOB, dispatch_stamp: 4 }], error: null };
    state.dispatch = { data: null, error: { code: "08006" } };
    await reapRoute.POST(request({}));
    await flush();
    assert.deepEqual(state.publishedImage.map((row) => row.jobId), [IMAGE_JOB]);
    assert.equal(state.published.length, 0);
  } finally {
    sb.from = originalFrom;
    delete process.env.RAG_AUTO_INDEX;
  }
});
