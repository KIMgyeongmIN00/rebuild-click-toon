/* eslint-disable @typescript-eslint/no-require-imports */
// Automatic visual indexing (0019, lib/rag/index-*.ts, app/api/jobs/index). No network, no paid
// calls: Supabase, R2, QStash and OpenAI are stubs. The SQL itself is checked by
// supabase/bootstrap/0019_visual_index_jobs_verify.sql against a real database.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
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
const GEN = "0b7a1b0e-2222-4222-8222-222222222222";
const OWNER = "0b7a1b0e-3333-4333-8333-333333333333";
const LEASE = "0b7a1b0e-4444-4444-8444-444444444444";
const RESULT_PATH = "fixture-character/fixture-result.png";
const REVISION = "results/0b7a1b0e-5555-4555-8555-555555555555.png";

// ---------- fixtures ----------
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
function png({ width = 1024, height = 1536, extra = [] } = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), ...extra, chunk("IDAT", Buffer.from("pixels")), chunk("IEND"),
  ]);
}
const SECRET_TEXT = "Author fixture-person GPS 37.5";
const imageBytes = png({ extra: [chunk("tEXt", Buffer.from(`Comment\0${SECRET_TEXT}`)), chunk("eXIf", Buffer.from("exif-data"))] });
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

function geometry() {
  return {
    version: 1,
    figures: [{ figure: 1, bodyFacing: "front", headFacing: "front", screenPosition: "center", gaze: "", headNote: "", visibleLimbs: [], hiddenLimbs: [] }],
    relations: [],
    composition: { shot: "full_body", cameraAngle: "eye_level", notes: "standing" },
    color: { tone: "", palette: [], light: "" },
    sketch: { lineWeight: "medium", linework: "" },
    background: "", avoid: [], uncertain: [],
  };
}
const VECTOR = [1, ...Array(1535).fill(0)];

// ---------- stubs ----------
let state;
function reset() {
  state = {
    rpc: [],
    claim: { claim_outcome: "claimed", claim_lease: LEASE, claim_generation: GEN, claim_attempt: 1 },
    claimError: null,
    job: { analysis_version: 1, embedding_model: "text-embedding-3-small" },
    generation: { id: GEN, owner: OWNER, kind: "pose", status: "done", model: "gpt-image-2", result_path: RESULT_PATH },
    source: { source_path: RESULT_PATH, owner_id: OWNER },
    existing: null,
    auditError: null,
    auditWriteError: null,
    image: { bytes: Uint8Array.from(imageBytes), contentType: "image/png", revision: REVISION, sha256: sha(imageBytes) },
    readImageError: null,
    store: "stored",
    storeError: null,
    finishError: null,
    reconcile: { data: 0, error: null },
    dispatch: { data: [], error: null },
    analysis: [],
    analysisResult: () => ({ output_text: JSON.stringify(geometry()), usage: { input_tokens: 900, output_tokens: 300 }, model: "gpt-6.1-terra" }),
    embeddings: [],
    embeddingResult: () => ({ data: [{ embedding: VECTOR }], usage: { prompt_tokens: 60, total_tokens: 60 }, model: "text-embedding-3-small" }),
    events: [],
    published: [],
    publishError: null,
    after: [],
    logs: [],
  };
}
reset();

function query(table) {
  const filters = {};
  const result = () => {
    if (table === "visual_index_jobs") return { data: state.job, error: null };
    if (table === "generations") return { data: state.generation, error: null };
    if (table === "visual_embedding_sources") return { data: state.source, error: null };
    if (table === "visual_embeddings") return { data: state.existing, error: null };
    if (table === "ai_call_events") return { data: [], error: state.auditError };
    throw new Error(`unexpected table ${table}`);
  };
  const builder = {
    select() { return builder; },
    eq(field, value) { filters[field] = value; return builder; },
    limit() { return builder; },
    maybeSingle: async () => result(),
    then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
    upsert(row) {
      return { abortSignal: async () => {
        if (state.auditWriteError) return { error: state.auditWriteError };
        state.events.push(row);
        return { error: null };
      } };
    },
  };
  return builder;
}
function rpcResult(name, args) {
  state.rpc.push([name, args]);
  if (name === "claim_visual_index_job") return { data: state.claimError ? null : [state.claim], error: state.claimError };
  if (name === "finish_visual_index_job") return { data: !state.finishError, error: state.finishError };
  if (name === "store_visual_index_result") return { data: state.storeError ? null : state.store, error: state.storeError };
  if (name === "reconcile_visual_result_embeddings") return state.reconcile;
  if (name === "take_visual_index_dispatch") return state.dispatch;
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
    this.responses = { create: async (body) => { state.analysis.push(body); return state.analysisResult(body); } };
    this.embeddings = { create: async (body) => { state.embeddings.push(body); return state.embeddingResult(body); } };
  }
}

let signed = true;
const load = Module._load;
Module._load = function (name, parent, ...rest) {
  const mocks = {
    openai: Object.assign(FakeOpenAI, { default: FakeOpenAI }),
    "next/server": {
      NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) },
      after: (callback) => { state.after.push(callback); },
    },
    "@opennextjs/cloudflare": { getCloudflareContext: () => { throw new Error("no worker context"); } },
    "@/lib/supabase/server": { serverSupabase: () => sb, RESULT_BUCKET: "results" },
    "@/lib/storage/images": {
      readImageRevision: async (bucket, pathname, max) => {
        assert.equal(bucket, "results");
        assert.equal(pathname, RESULT_PATH);
        assert.ok(max >= 1024 * 1024);
        if (state.readImageError) throw state.readImageError;
        return state.image;
      },
    },
    "@/lib/server/log": {
      logFailure: (scope, error, context) => { state.logs.push({ scope, error, context }); },
      redact: (text) => text,
    },
    "@/lib/jobs/qstash": {
      QSTASH_INDEX_PATH: "/api/jobs/index",
      QSTASH_REAP_PATH: "/api/jobs/reap",
      qstashConfigured: () => true,
      verifyQstashRequest: async () => signed,
      publishVisualIndexJob: async (origin, jobId, stamp) => {
        if (state.publishError) throw state.publishError;
        state.published.push({ origin, jobId, stamp });
      },
    },
    "@/lib/server/account-object-cleanup": { reapAccountObjects: async () => {} },
    "@/lib/analytics/generation": { trackGenerationOutcome: async () => {} },
  };
  if (name in mocks) return mocks[name];
  if (name.startsWith("@/")) {
    const base = path.join(repo, name.slice(2));
    for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
      if (fs.existsSync(candidate)) return load.call(this, candidate, parent, ...rest);
    }
  }
  return load.call(this, name, parent, ...rest);
};

process.env.OPENAI_API_KEY = "fixture-only";
const { autoIndexConfig, dispatchVisualIndexJobs, retryDelaySeconds } = require("../lib/rag/index-queue.ts");
const { processVisualIndexJob } = require("../lib/rag/index-job.ts");
const { prepareIndexImage, cleanPng } = require("../lib/rag/index-image.ts");
const geometryModule = require("../lib/rag/geometry-analysis.ts");
const indexRoute = require("../app/api/jobs/index/route.ts");
const reapRoute = require("../app/api/jobs/reap/route.ts");

const ON = { enabled: true, dailyLimit: 50, concurrency: 1, maxAttempts: 3 };
const run = (config = ON) => processVisualIndexJob(JOB, { sb, config });
const calls = (name) => state.rpc.filter(([rpc]) => rpc === name).map(([, args]) => args);
const paidCalls = () => state.analysis.length + state.embeddings.length;
const flush = async () => { for (const callback of state.after.splice(0)) await callback(); };

beforeEach(reset);

// ---------- settings ----------
test("the switch is off unless exactly true, and limits are clamped conservatively", () => {
  assert.deepEqual(autoIndexConfig({}), { enabled: false, dailyLimit: 50, concurrency: 1, maxAttempts: 3 });
  for (const value of ["TRUE", "1", "yes", " true"]) assert.equal(autoIndexConfig({ RAG_AUTO_INDEX: value }).enabled, false);
  // Independent of the retrieval flags.
  assert.equal(autoIndexConfig({ PRE_ANALYSIS_RAG: "true", GENERATION_RAG: "true" }).enabled, false);
  assert.deepEqual(autoIndexConfig({
    RAG_AUTO_INDEX: "true", RAG_AUTO_INDEX_DAILY_LIMIT: "99999", RAG_AUTO_INDEX_CONCURRENCY: "8", RAG_AUTO_INDEX_MAX_ATTEMPTS: "0",
  }), { enabled: true, dailyLimit: 1000, concurrency: 2, maxAttempts: 1 });
  assert.equal(autoIndexConfig({ RAG_AUTO_INDEX_DAILY_LIMIT: "abc" }).dailyLimit, 50);
  assert.deepEqual([1, 2, 3, 10].map(retryDelaySeconds), [600, 1200, 2400, 21600]);
});

// ---------- the job ----------
test("a claimed job is analyzed once, embedded once and stored under its lease with one trace", async () => {
  const result = await run();
  assert.deepEqual(result, { outcome: "indexed" });
  assert.deepEqual(calls("claim_visual_index_job"), [{ p_job: JOB, p_lease_seconds: 300, p_max_attempts: 3, p_daily_limit: 50, p_concurrency: 1 }]);
  assert.equal(state.analysis.length, 1);
  assert.equal(state.embeddings.length, 1);

  // The shared backfill contract, with the stored image after metadata removal.
  const body = state.analysis[0];
  const image = body.input[0].content[1].image_url;
  const expected = geometryModule.geometryAnalysisRequest({
    model: "gpt-6.1-terra", schema: require("../lib/providers/scene-analysis.ts").SCENE_ANALYSIS_JSON_SCHEMA,
    image: { mime: "image/png", base64: image.split(",")[1] },
  });
  assert.deepEqual(body, expected);
  assert.match(image, /^data:image\/png;base64,/);
  const sent = Buffer.from(image.split(",")[1], "base64");
  assert.ok(!sent.includes(Buffer.from(SECRET_TEXT)) && !sent.includes(Buffer.from("eXIf")) && sent.includes(Buffer.from("IDAT")));

  const [store] = calls("store_visual_index_result");
  assert.equal(store.p_job, JOB);
  assert.equal(store.p_lease, LEASE);
  assert.equal(store.p_source_path, RESULT_PATH);
  assert.equal(store.p_owner, OWNER);
  assert.equal(store.p_revision, REVISION);
  assert.equal(store.p_analysis_version, 1);
  assert.equal(store.p_model, "text-embedding-3-small");
  assert.deepEqual(JSON.parse(store.p_embedding), VECTOR);
  assert.equal(store.p_analysis.background, "");
  assert.match(state.embeddings[0].input, /^Pose: standing\nComposition: 3:4; full body; center\n/);

  assert.deepEqual(state.events.map((event) => event.operation), ["rag_index_analysis", "rag_index_embedding"]);
  assert.equal(new Set(state.events.map((event) => event.trace_id)).size, 1);
  assert.ok(state.events.every((event) => event.generation_id === GEN && event.status === "ok"));
  assert.ok(state.events[0].cost_usd > 0 && state.events[1].cost_usd > 0);
  assert.equal(state.events[0].input_meta.images[0].role, "index_image");
  assert.doesNotMatch(JSON.stringify(state.events), new RegExp(`${OWNER}|${RESULT_PATH}|fixture-person|standing`));
  assert.equal(calls("finish_visual_index_job").length, 0);
});

test("duplicate delivery, concurrency, daily cap and finished jobs make no paid call", async () => {
  for (const outcome of ["busy", "concurrency", "daily_cap", "finished", "not_due", "exhausted", "missing"]) {
    reset();
    state.claim = { claim_outcome: outcome, claim_lease: null, claim_generation: null, claim_attempt: null };
    assert.deepEqual(await run(), { outcome });
    assert.equal(paidCalls(), 0, outcome);
    assert.equal(calls("store_visual_index_result").length + calls("finish_visual_index_job").length, 0);
  }
});

test("model, output, embedding and storage errors become bounded retries on the job only", async () => {
  const cases = [
    ["analysis_error", () => { state.analysisResult = () => { throw Object.assign(new Error("upstream"), { status: 503 }); }; }, 1, 0],
    ["invalid_analysis", () => { state.analysisResult = () => ({ output_text: "{not json", usage: {} }); }, 1, 0],
    ["embedding_error", () => { state.embeddingResult = () => { throw Object.assign(new Error("rate"), { status: 429 }); }; }, 1, 1],
    ["storage_error", () => { state.readImageError = new Error("r2 down"); }, 0, 0],
    ["store_error", () => { state.storeError = { code: "57014", message: "timeout" }; }, 1, 1],
    ["audit_unavailable", () => { state.auditError = { code: "PGRST205" }; }, 0, 0],
  ];
  for (const [reason, arrange, analyses, embeddings] of cases) {
    reset();
    state.claim.claim_attempt = 2;
    arrange();
    assert.deepEqual(await run(), { outcome: "retry", reason }, reason);
    assert.equal(state.analysis.length, analyses, reason);
    assert.equal(state.embeddings.length, embeddings, reason);
    assert.deepEqual(calls("finish_visual_index_job"), [{
      p_job: JOB, p_lease: LEASE, p_outcome: "retry", p_reason: reason, p_retry_seconds: 1200, p_max_attempts: 3,
    }], reason);
    // Failed provider attempts are still recorded.
    if (reason === "analysis_error") assert.equal(state.events[0].status, "error");
  }
});

test("an audit write failure does not stop or repeat the paid calls (same policy as the backfill)", async () => {
  state.auditWriteError = { code: "08006", message: "connection lost" };
  assert.deepEqual(await run(), { outcome: "indexed" });
  assert.equal(paidCalls(), 2);
  assert.equal(state.events.length, 0);
});

test("deleted, unfinished, demo, concept or no-longer-eligible results are skipped without paid calls", async () => {
  const cases = [
    ["not_eligible", () => { state.generation = null; }],
    ["not_eligible", () => { state.generation.status = "failed"; }],
    ["not_eligible", () => { state.generation.model = "demo"; }],
    ["not_eligible", () => { state.generation.kind = "concept"; }],
    ["source_unavailable", () => { state.source = null; }],
    ["source_unavailable", () => { state.source.source_path = "other/path.png"; }],
    ["source_unavailable", () => { state.image = null; }],
    ["source_changed", () => { state.image = { ...state.image, sha256: "0".repeat(64) }; }],
    ["already_indexed", () => { state.existing = { source_path: RESULT_PATH, owner_id: OWNER, analysis_version: 1 }; }],
    ["contract_mismatch", () => { state.job = { analysis_version: 2, embedding_model: "text-embedding-3-small" }; }],
  ];
  for (const [reason, arrange] of cases) {
    reset();
    arrange();
    assert.deepEqual(await run(), { outcome: "skipped", reason }, reason);
    assert.equal(paidCalls(), 0, reason);
    assert.equal(calls("store_visual_index_result").length, 0, reason);
  }
  // A vector of another file (replaced image) is indexed again.
  reset();
  state.existing = { source_path: "old/path.png", owner_id: OWNER, analysis_version: 1 };
  assert.deepEqual(await run(), { outcome: "indexed" });
});

test("an image that is not a plain still picture fails permanently before any paid call", async () => {
  state.image = { ...state.image, bytes: Uint8Array.from(Buffer.from("GIF89a-not-supported-image-bytes-0000")), sha256: null };
  assert.deepEqual(await run(), { outcome: "failed", reason: "invalid_image" });
  assert.equal(paidCalls(), 0);
});

test("visibility removal, deletion or replacement during the paid calls is decided by the DB store", async () => {
  state.store = "stale";
  assert.deepEqual(await run(), { outcome: "stale" });
  reset();
  state.store = "lease_lost";
  assert.deepEqual(await run(), { outcome: "lease_lost" });
  assert.equal(calls("finish_visual_index_job").length, 0);
});

test("a lost finish write is logged and left to lease expiry", async () => {
  state.generation = null;
  state.finishError = { code: "08006", message: "connection lost" };
  assert.deepEqual(await run(), { outcome: "skipped", reason: "not_eligible" });
  assert.ok(state.logs.some((entry) => entry.scope === "visual index finish failed"));
});

test("without the 0019 migration the job reports not_migrated and the dispatcher stays quiet", async () => {
  state.claimError = { code: "PGRST202", message: "Could not find the function" };
  assert.deepEqual(await run(), { outcome: "not_migrated" });
  assert.equal(paidCalls(), 0);
  reset();
  state.reconcile = { data: null, error: { code: "PGRST202" } };
  assert.deepEqual(await dispatchVisualIndexJobs({ sb, publish: async () => assert.fail("published"), config: ON }), { skipped: "not_migrated" });
  assert.equal(state.logs.length, 0);
});

// ---------- dispatch ----------
test("dispatch does nothing while switched off", async () => {
  assert.deepEqual(await dispatchVisualIndexJobs({ sb, publish: async () => assert.fail("published"), config: { ...ON, enabled: false } }), { skipped: "disabled" });
  assert.equal(state.rpc.length, 0);
});

test("dispatch reconciles visibility, publishes due jobs and survives publish failures", async () => {
  state.reconcile = { data: 2, error: null };
  state.dispatch = { data: [{ job_id: JOB, dispatch_stamp: 1700000000000 }, { job_id: GEN, dispatch_stamp: 1700000000001 }], error: null };
  const published = [];
  let first = true;
  const result = await dispatchVisualIndexJobs({
    sb, config: { ...ON, concurrency: 2, dailyLimit: 7 },
    publish: async (jobId, stamp) => {
      if (first) { first = false; throw new Error("qstash 500"); }
      published.push([jobId, stamp]);
    },
  });
  assert.deepEqual(result, { published: 1, publishFailed: 1, reconciled: 2 });
  assert.deepEqual(published, [[GEN, 1700000000001]]);
  assert.deepEqual(calls("reconcile_visual_result_embeddings"), [{ p_model: "text-embedding-3-small", p_version: 1, p_limit: 200 }]);
  assert.deepEqual(calls("take_visual_index_dispatch"), [{ p_concurrency: 2, p_daily_limit: 7, p_republish_seconds: 900 }]);
  // Only the job id reaches the log.
  assert.deepEqual(state.logs.map((entry) => entry.context), [{ jobId: JOB }]);
});

test("a reconcile error does not block publishing", async () => {
  state.reconcile = { data: null, error: { code: "57014", message: "statement timeout" } };
  state.dispatch = { data: [{ job_id: JOB, dispatch_stamp: 1 }], error: null };
  const result = await dispatchVisualIndexJobs({ sb, config: ON, publish: async () => {} });
  assert.deepEqual(result, { published: 1, publishFailed: 0, reconciled: null });
});

// ---------- routes ----------
const request = (body, signature = "signed") => ({
  text: async () => JSON.stringify(body),
  headers: new Headers(signature ? { "upstash-signature": signature } : {}),
  nextUrl: { origin: "http://localhost" },
});

test("the index endpoint verifies the signature before anything else", async () => {
  signed = false;
  try {
    const response = await indexRoute.POST(request({ jobId: JOB }, "forged"));
    assert.equal(response.status, 401);
    assert.equal(state.rpc.length, 0);
  } finally {
    signed = true;
  }
});

test("the index endpoint leaves jobs pending while switched off and ignores malformed messages", async () => {
  const saved = process.env.RAG_AUTO_INDEX;
  delete process.env.RAG_AUTO_INDEX;
  try {
    const off = await indexRoute.POST(request({ jobId: JOB }));
    assert.deepEqual(off.body, { ok: true, skipped: "disabled" });
    process.env.RAG_AUTO_INDEX = "true";
    const malformed = await indexRoute.POST(request({ jobId: JOB, ownerId: OWNER }));
    assert.equal(malformed.status, 200);
    assert.equal(state.rpc.length, 0);
    assert.equal(paidCalls(), 0);
  } finally {
    if (saved === undefined) delete process.env.RAG_AUTO_INDEX; else process.env.RAG_AUTO_INDEX = saved;
  }
});

test("the index endpoint answers 2xx on failures (no QStash retry) and chains the next job after finishing", async () => {
  process.env.RAG_AUTO_INDEX = "true";
  try {
    const done = await indexRoute.POST(request({ jobId: JOB }));
    assert.deepEqual(done.body, { ok: true, outcome: "indexed" });
    state.dispatch = { data: [{ job_id: GEN, dispatch_stamp: 5 }], error: null };
    await flush();
    assert.deepEqual(state.published, [{ origin: process.env.APP_URL ?? "http://localhost", jobId: GEN, stamp: 5 }]);

    reset();
    state.claimError = { code: "08006", message: "connection lost" };
    const failed = await indexRoute.POST(request({ jobId: JOB }));
    assert.equal(failed.status, 200);
    assert.deepEqual(failed.body, { ok: false });
    assert.equal(state.after.length, 0);

    reset();
    state.claim = { claim_outcome: "busy", claim_lease: null, claim_generation: null, claim_attempt: null };
    const busy = await indexRoute.POST(request({ jobId: JOB }));
    assert.deepEqual(busy.body, { ok: true, outcome: "busy" });
    assert.equal(state.after.length, 0);
  } finally {
    delete process.env.RAG_AUTO_INDEX;
  }
});

test("the reaper keeps failing stuck generations when index dispatch fails, and dispatches only when switched on", async () => {
  const reaped = [];
  const generationsQuery = {
    update(values) { reaped.push(values); return this; },
    in() { return this; }, lt() { return this; }, is() { return this; },
    select: async () => ({ data: [], error: null }),
  };
  const originalFrom = sb.from;
  sb.from = (table) => table === "generations" ? generationsQuery : originalFrom(table);
  try {
    process.env.RAG_AUTO_INDEX = "true";
    state.reconcile = { data: null, error: { code: "08006" } };
    state.dispatch = { data: null, error: { code: "08006" } };
    const response = await reapRoute.POST(request({}));
    assert.equal(response.status, 200);
    assert.equal(reaped.length, 2);
    await flush();
    assert.ok(calls("take_visual_index_dispatch").length === 1);

    reset();
    delete process.env.RAG_AUTO_INDEX;
    await reapRoute.POST(request({}));
    await flush();
    assert.equal(state.rpc.filter(([name]) => name !== "credit_refund").length, 0);
  } finally {
    sb.from = originalFrom;
    delete process.env.RAG_AUTO_INDEX;
  }
});

// ---------- image preparation (no decoding in the Worker) ----------
test("PNG metadata chunks are removed without re-encoding; animation and odd files are refused", () => {
  const cleaned = cleanPng(Uint8Array.from(imageBytes));
  assert.equal(cleaned.width, 1024);
  assert.equal(cleaned.height, 1536);
  assert.equal(cleaned.mime, "image/png");
  assert.deepEqual(Buffer.from(cleaned.bytes), png());
  assert.equal(prepareIndexImage(Uint8Array.from(png({ extra: [chunk("acTL", Buffer.alloc(8))] }))), null);
  assert.equal(prepareIndexImage(Uint8Array.from(png({ width: 16, height: 16 }))), null);
  assert.equal(prepareIndexImage(Uint8Array.from(png({ width: 8000, height: 8000 }))), null);
  assert.equal(prepareIndexImage(Uint8Array.from(png({ extra: [chunk("ABCD", Buffer.alloc(2))] }))), null);
  assert.equal(prepareIndexImage(Uint8Array.from(png().subarray(0, 40))), null);
  // Private ancillary chunks (e.g. C2PA manifests) are dropped, not refused.
  assert.deepEqual(Buffer.from(prepareIndexImage(Uint8Array.from(png({ extra: [chunk("caBX", Buffer.from("manifest"))] }))).bytes), png());
});

test("JPEG keeps the image segments and drops EXIF and comments at result sizes", () => {
  const segment = (marker, data) => Buffer.concat([Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255]), data]);
  const sof = Buffer.from([8, 0x06, 0x00, 0x04, 0x00, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]); // 1024 x 1536
  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8]), segment(0xe0, Buffer.from("JFIF\0")), segment(0xe1, Buffer.from(`Exif\0\0${SECRET_TEXT}`)),
    segment(0xfe, Buffer.from(SECRET_TEXT)), segment(0xc0, sof), segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.from([1, 2, 3, 0xff, 0xd9]),
  ]);
  const cleaned = prepareIndexImage(Uint8Array.from(jpeg));
  assert.equal(cleaned.mime, "image/jpeg");
  assert.equal(cleaned.width, 1024);
  assert.equal(cleaned.height, 1536);
  assert.ok(!Buffer.from(cleaned.bytes).includes(Buffer.from(SECRET_TEXT)));
});

// ---------- static guarantees ----------
test("completion paths are untouched: the outbox is a DB trigger that can never fail the done update", () => {
  const sql = fs.readFileSync(path.join(repo, "supabase/bootstrap/0019_visual_index_jobs.sql"), "utf8");
  const trigger = sql.slice(sql.indexOf("create function public.record_visual_index_job"), sql.indexOf("create trigger"));
  assert.match(trigger, /exception when others then/);
  assert.match(sql, /when \(new\.status = 'done' and old\.status is distinct from 'done'\s+and new\.kind = 'pose' and new\.model is distinct from 'demo'/);
  for (const file of ["lib/generation/finalize.ts", "lib/jobs/demo.ts", "app/api/jobs/run/route.ts", "lib/jobs/dispatch.ts"]) {
    assert.doesNotMatch(fs.readFileSync(path.join(repo, file), "utf8"), /visual_index|index-job|index-queue/, file);
  }
  // Service role only.
  const functions = [...sql.matchAll(/create function (public\.[a-z_]+)\(/g)].map((match) => match[1]);
  assert.equal(functions.length, 7);
  for (const name of functions) {
    assert.match(sql, new RegExp(`revoke all on function ${name.replace(".", "\\.")}\\([^)]*\\) from public, anon, authenticated;`), name);
  }
  assert.equal((sql.match(/security definer set search_path = ''/g) ?? []).length, 7);
  assert.match(sql, /revoke all on table public\.visual_index_jobs, public\.visual_index_daily_usage from public, anon, authenticated, service_role;/);
});

test("the backfill uses the shared analysis contract instead of its own copy", () => {
  const script = fs.readFileSync(path.join(repo, "scripts/backfill-visual-embeddings.mjs"), "utf8");
  assert.match(script, /geometry\.geometryAnalysisRequest\(/);
  assert.doesNotMatch(script, /Describe only the pose, camera/);
  for (const file of ["lib/rag/index-job.ts", "lib/rag/index-image.ts", "app/api/jobs/index/route.ts"]) {
    assert.doesNotMatch(fs.readFileSync(path.join(repo, file), "utf8"), /from "sharp"|import\("sharp"\)|require\("sharp"\)/, file);
  }
});
