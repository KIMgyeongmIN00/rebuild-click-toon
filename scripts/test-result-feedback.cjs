/* eslint-disable @typescript-eslint/no-require-imports */
// Result feedback (bootstrap/0021): the rating routes, owner-only access, change and cancel,
// the server-side retrieval record, and the app before 0021 is applied. The database is an
// in-memory stand-in for the 0021 functions; supabase/bootstrap/0021_result_feedback_verify.sql
// checks the real ones. node --test scripts/test-result-feedback.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const OWNER = "5b0f7a52-1c2d-4e3f-8a9b-0c1d2e3f4a5b";
const OTHER = "6c1f8b63-2d3e-4f40-9bac-1d2e3f4a5b6c";
const AGREED = { agreements: { age14: true, terms: true, privacy: true } };
const WORK = "11111111-1111-4111-8111-111111111111";
const CONCEPT = "22222222-2222-4222-8222-222222222222";
const PHOTO = "33333333-3333-4333-8333-333333333333";

let user;
let migrated;
/** bootstrap/0033 applied: reasons and the popup offer. */
let detailed;
let offered;
let failure;
let db;
let calls;
const logs = [];

const missing = { code: "PGRST202", message: "Could not find the function public.set_generation_feedback in the schema cache" };
function rpc(name, args) {
  calls.push([name, args]);
  const answer = () => {
    if (!migrated) return { data: null, error: missing };
    if (failure) return { data: null, error: failure };
    if (name.endsWith("_detail") || name === "offer_generation_feedback") {
      if (!detailed) return { data: null, error: missing };
      const work = db.generations[args.p_generation];
      const state = !work || work.owner !== args.p_owner ? "not_found" : !work.eligible ? "not_eligible" : null;
      if (name === "offer_generation_feedback") return { data: state === "not_found" ? null : !state && offered, error: null };
      if (state) return { data: { state, reason: null }, error: null };
      if (name.startsWith("set_")) Object.assign(work, { rating: args.p_rating, reason: args.p_reason });
      return { data: { state: work.rating ?? "none", reason: work.reason ?? null }, error: null };
    }
    if (name === "get_generation_feedback" || name === "set_generation_feedback") {
      const work = db.generations[args.p_generation];
      if (!work || work.owner !== args.p_owner) return { data: "not_found", error: null };
      if (!work.eligible) return { data: "not_eligible", error: null };
      if (name === "set_generation_feedback") work.rating = args.p_rating;
      return { data: work.rating ?? "none", error: null };
    }
    if (name === "set_photo_pose_feedback") {
      const row = db.photos[args.p_id];
      if (!row || row.owner !== args.p_owner) return { data: "not_found", error: null };
      row.rating = args.p_rating;
      return { data: row.rating ?? "none", error: null };
    }
    if (name === "record_generation_rag" || name === "create_photo_pose_feedback") return { data: name === "create_photo_pose_feedback" ? PHOTO : true, error: null };
    throw new Error(`unexpected rpc ${name}`);
  };
  const promise = Promise.resolve().then(answer);
  return { abortSignal: () => promise, then: (resolve, reject) => promise.then(resolve, reject) };
}

const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "next/server") return { NextResponse: { json: (body, init) => ({ body: JSON.parse(JSON.stringify(body)), status: init?.status ?? 200 }) } };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return { serverSupabase: () => ({ rpc }) };
  if (name === "@/lib/server/log") return { logFailure: (scope, error, context) => logs.push({ scope, error, context }) };
  if (name === "@/lib/server/feed") return { UUID: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i };
  if (name.startsWith("@/")) return load.call(this, path.join(__dirname, "..", name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};

const generationRoute = require("../app/api/generations/[id]/feedback/route.ts");
const photoRoute = require("../app/api/reference-pose/[id]/feedback/route.ts");
const feedback = require("../lib/server/result-feedback.ts");
const { nextRating, feedbackBodySchema } = require("../lib/ui/result-feedback.ts");
const { FRIENDLY } = require("../lib/ui/friendly-error.ts");

function reset() {
  user = { id: OWNER, user_metadata: AGREED };
  migrated = true;
  detailed = true;
  offered = true;
  failure = null;
  calls = [];
  logs.length = 0;
  db = {
    generations: { [WORK]: { owner: OWNER, eligible: true }, [CONCEPT]: { owner: OWNER, eligible: false } },
    photos: { [PHOTO]: { owner: OWNER } },
  };
}
const ctx = (id) => ({ params: Promise.resolve({ id }) });
const read = (id) => generationRoute.GET({}, ctx(id));
const rate = (id, body) => generationRoute.PUT({ json: async () => body }, ctx(id));
const ratePhoto = (id, body) => photoRoute.PUT({ json: async () => body }, ctx(id));

test("pressing the chosen rating again cancels it; the other one switches", () => {
  assert.equal(nextRating(null, "good"), "good");
  assert.equal(nextRating("good", "good"), null);
  assert.equal(nextRating("good", "bad"), "bad");
  assert.equal(nextRating("bad", "bad"), null);
});

test("generation: the owner rates, gives a reason, changes and cancels; reading returns the same value", async () => {
  reset();
  assert.deepEqual(await read(WORK), { status: 200, body: { available: true, rating: null, reason: null } });
  assert.deepEqual(await rate(WORK, { rating: "good", surface: "popup" }), { status: 200, body: { rating: "good", reason: null } });
  assert.deepEqual((await read(WORK)).body, { available: true, rating: "good", reason: null });
  assert.deepEqual((await rate(WORK, { rating: "bad", reason: null, surface: "toolbar" })).body, { rating: "bad", reason: null });
  assert.deepEqual((await rate(WORK, { rating: "bad", reason: "pose", surface: "popup" })).body, { rating: "bad", reason: "pose" });
  assert.deepEqual((await read(WORK)).body, { available: true, rating: "bad", reason: "pose" });
  assert.deepEqual((await rate(WORK, { rating: null })).body, { rating: null, reason: null });
});

test("generation: only the rating, reason and place are sent; owner and retrieval use come from the server", async () => {
  reset();
  await rate(WORK, { rating: "bad", reason: "style", surface: "works" });
  assert.deepEqual(calls.at(-1), ["set_generation_feedback_detail", { p_owner: OWNER, p_generation: WORK, p_rating: "bad", p_reason: "style", p_surface: "works" }]);
  for (const body of [null, {}, { rating: "great" }, { rating: 1 }, { rating: "good", ragUsed: true }, { rating: "good", owner: OTHER }, { rating: "good", examples: 2 },
    { rating: "good", reason: "pose" }, { rating: null, reason: "pose" }, { rating: "bad", reason: "ugly" }, { rating: "bad", surface: "home" }]) {
    calls = [];
    assert.deepEqual(await rate(WORK, body), { status: 400, body: { error: FRIENDLY.badRequest } }, JSON.stringify(body));
    assert.deepEqual(calls, []);
  }
});

test("popup offer: the database decides; nothing is asked before 0033 or when it fails", async () => {
  reset();
  const offer = (id) => generationRoute.POST({}, ctx(id));
  assert.deepEqual(await offer(WORK), { status: 200, body: { ask: true } });
  assert.deepEqual(calls.at(-1), ["offer_generation_feedback", { p_owner: OWNER, p_generation: WORK, p_every: 3 }]);
  offered = false;
  assert.deepEqual((await offer(WORK)).body, { ask: false });
  offered = true;
  assert.deepEqual((await offer(CONCEPT)).body, { ask: false });
  user = { id: OTHER, user_metadata: AGREED };
  assert.equal((await offer(WORK)).status, 404);
  user = null;
  assert.equal((await offer(WORK)).status, 401);
  user = { id: OWNER, user_metadata: AGREED };
  detailed = false;
  assert.deepEqual(await offer(WORK), { status: 200, body: { ask: false } });
  failure = { code: "08006", message: "connection lost" };
  assert.deepEqual(await offer(WORK), { status: 200, body: { ask: false } });
});

test("before 0033: ratings still save through the 0021 functions, without a reason", async () => {
  reset();
  detailed = false;
  assert.deepEqual(await rate(WORK, { rating: "bad", reason: "pose", surface: "popup" }), { status: 200, body: { rating: "bad", reason: null } });
  assert.deepEqual(calls.at(-1), ["set_generation_feedback", { p_owner: OWNER, p_generation: WORK, p_rating: "bad" }]);
  assert.deepEqual((await read(WORK)).body, { available: true, rating: "bad", reason: null });
  assert.deepEqual(logs, []);
});

test("generation: signed out is 401; someone else's or an unknown id is 404 and changes nothing", async () => {
  reset();
  user = null;
  assert.equal((await read(WORK)).status, 401);
  assert.equal((await rate(WORK, { rating: "good" })).status, 401);
  user = { id: OTHER, user_metadata: AGREED };
  assert.equal((await read(WORK)).status, 404);
  assert.equal((await rate(WORK, { rating: "bad" })).status, 404);
  assert.equal(db.generations[WORK].rating, undefined);
  user = { id: OWNER, user_metadata: AGREED };
  assert.equal((await read("not-an-id")).status, 404);
  assert.equal((await rate("not-an-id", { rating: "good" })).status, 404);
  assert.equal((await read("99999999-9999-4999-8999-999999999999")).status, 404);
});

test("generation: concept art, demo and unfinished results offer no feedback", async () => {
  reset();
  assert.deepEqual(await read(CONCEPT), { status: 200, body: { available: false, rating: null, reason: null } });
  assert.equal((await rate(CONCEPT, { rating: "good" })).status, 404);
});

test("before 0021: reading says unavailable, rating answers 503, nothing is logged", async () => {
  reset();
  migrated = false;
  assert.deepEqual(await read(WORK), { status: 200, body: { available: false, rating: null, reason: null } });
  assert.deepEqual(await rate(WORK, { rating: "good" }), { status: 503, body: { error: FRIENDLY.feedbackSave } });
  assert.deepEqual(await ratePhoto(PHOTO, { rating: "good" }), { status: 503, body: { error: FRIENDLY.feedbackSave } });
  assert.deepEqual(logs, []);
});

test("a database failure answers with catalogue copy and logs no member id", async () => {
  reset();
  failure = { code: "08006", message: "connection lost" };
  assert.deepEqual(await rate(WORK, { rating: "good" }), { status: 500, body: { error: FRIENDLY.feedbackSave } });
  assert.equal((await read(WORK)).status, 500);
  assert.ok(logs.length > 0);
  assert.ok(!JSON.stringify(logs).includes(OWNER));
});

test("photo analysis: the owner rates, changes and cancels; someone else's id is 404", async () => {
  reset();
  assert.deepEqual(await ratePhoto(PHOTO, { rating: "bad" }), { status: 200, body: { rating: "bad" } });
  assert.deepEqual((await ratePhoto(PHOTO, { rating: "good" })).body, { rating: "good" });
  assert.deepEqual((await ratePhoto(PHOTO, { rating: null })).body, { rating: null });
  assert.deepEqual(calls.at(-1), ["set_photo_pose_feedback", { p_owner: OWNER, p_id: PHOTO, p_rating: null }]);
  user = { id: OTHER, user_metadata: AGREED };
  assert.equal((await ratePhoto(PHOTO, { rating: "good" })).status, 404);
  assert.equal(db.photos[PHOTO].rating, null);
  user = null;
  assert.equal((await ratePhoto(PHOTO, { rating: "good" })).status, 401);
  user = { id: OWNER, user_metadata: AGREED };
  assert.equal((await ratePhoto(PHOTO, { rating: "good", poseExamples: 3 })).status, 400);
  assert.equal(feedbackBodySchema.safeParse({ rating: "good", feedbackId: PHOTO }).success, false);
});

test("generation record: what actually reached the image call, decided from the run's audit", () => {
  const audit = (rag, preAnalysis) => ({ provider: "openai", model: "m", requestId: null, durationMs: 1, usage: null, ...(rag ? { rag } : {}), ...(preAnalysis ? { preAnalysis: { outcome: preAnalysis } } : {}) });
  const rag = (extra) => ({ paths: ["analysis", "generation"], outcome: "adopted", failedStages: [], ownerCandidates: 1, sharedCandidates: 2, analysisExamples: 2, referenceImage: false, durationMs: 10, ...extra });
  assert.deepEqual(feedback.generationRagRecord(audit()), { p_enabled: false, p_outcome: "off", p_analysis_examples: 0, p_reference_image: false });
  assert.deepEqual(feedback.generationRagRecord(audit(rag(), "ok")), { p_enabled: true, p_outcome: "adopted", p_analysis_examples: 2, p_reference_image: false });
  // Examples only count when the analysis that carried them was applied.
  assert.deepEqual(feedback.generationRagRecord(audit(rag(), "timeout")), { p_enabled: true, p_outcome: "adopted", p_analysis_examples: 0, p_reference_image: false });
  assert.deepEqual(feedback.generationRagRecord(audit(rag({ analysisExamples: 0, referenceImage: true }), "facing")), { p_enabled: true, p_outcome: "adopted", p_analysis_examples: 0, p_reference_image: true });
  assert.deepEqual(feedback.generationRagRecord(audit(rag({ outcome: "below_threshold", analysisExamples: 0 }), "ok")), { p_enabled: true, p_outcome: "below_threshold", p_analysis_examples: 0, p_reference_image: false });
  for (const bad of [null, audit(rag({ analysisExamples: -1 })), audit(rag({ outcome: "Adopted; drop" })), audit(rag({ referenceImage: "yes" }))]) {
    assert.equal(feedback.generationRagRecord(bad), null);
  }
});

test("generation record: never throws, silent before 0021, logs codes only", async () => {
  reset();
  await feedback.recordGenerationRag(WORK, { provider: "openai" });
  assert.deepEqual(calls.at(-1), ["record_generation_rag", { p_generation: WORK, p_enabled: false, p_outcome: "off", p_analysis_examples: 0, p_reference_image: false }]);
  migrated = false;
  await feedback.recordGenerationRag(WORK, {});
  assert.deepEqual(logs, []);
  migrated = true;
  failure = { code: "08006", message: "connection to 10.0.0.1 lost" };
  await feedback.recordGenerationRag(WORK, {});
  const throwing = { rpc: () => { throw new Error("socket 10.0.0.1"); } };
  await feedback.recordGenerationRag(WORK, {}, throwing);
  await feedback.recordGenerationRag(WORK, { rag: "bad" });
  assert.equal(logs.length, 3);
  assert.ok(!JSON.stringify(logs).includes("10.0.0.1"));
});

test("photo record: the adopted count from the server's retrieval, null on failure or a slow database", async () => {
  reset();
  const summary = { outcome: "adopted", adopted: 3 };
  assert.equal(await feedback.createPhotoPoseFeedback(OWNER, true, summary), PHOTO);
  assert.deepEqual(calls.at(-1)[1], { p_owner: OWNER, p_enabled: true, p_outcome: "adopted", p_pose_examples: 3 });
  await feedback.createPhotoPoseFeedback(OWNER, true, null);
  assert.deepEqual(calls.at(-1)[1], { p_owner: OWNER, p_enabled: true, p_outcome: "error", p_pose_examples: 0 });
  await feedback.createPhotoPoseFeedback(OWNER, false, null);
  assert.deepEqual(calls.at(-1)[1], { p_owner: OWNER, p_enabled: false, p_outcome: "off", p_pose_examples: 0 });
  migrated = false;
  assert.equal(await feedback.createPhotoPoseFeedback(OWNER, true, summary), null);
  migrated = true;
  // A database that does not answer is given up on within the budget.
  const slow = { rpc: () => ({ abortSignal: (signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })))) }) };
  const started = Date.now();
  assert.equal(await feedback.createPhotoPoseFeedback(OWNER, true, summary, { sb: slow, budgetMs: 30 }), null);
  assert.ok(Date.now() - started < 1000);
  const odd = { rpc: () => ({ abortSignal: async () => ({ data: "not-a-uuid", error: null }) }) };
  assert.equal(await feedback.createPhotoPoseFeedback(OWNER, true, summary, { sb: odd }), null);
});

test("screens send the rating, reason and place only, and the admin summary is admin-only and reads no member data", () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const screen = read("components/result-feedback.tsx");
  assert.deepEqual(screen.match(/JSON\.stringify\([^)]*\)/g), ["JSON.stringify({ rating: next })", "JSON.stringify({ rating, reason, surface: from })"]);
  const admin = read("app/(app)/admin/feedback/page.tsx");
  assert.match(admin, /if \(!isAdmin\(await getSessionUser\(\)\)\) notFound\(\);/);
  assert.match(admin, /rpc\("result_feedback_summary"/);
  assert.match(admin, /rpc\("result_feedback_reason_summary"/);
  assert.doesNotMatch(admin, /\.from\(|owner|email/);
});
