/* eslint-disable @typescript-eslint/no-require-imports */
// Handler-level regression tests; all storage, auth, and queue calls are mocked.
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

let user = null;
let rpcCalls = [];
let owned = true;
let shared = [];
let rpcError = null;
let uploads = 0;
let demo = false;
let qstash = true;
const creditStatus = { plan: { id: "free", name: "무료", kind: "free", dailyFreeCredits: 10, monthlyCredits: 0, periodEnd: null }, unlimited: false, cost: 1, free: 10, freeRefillAt: null, paid: 0 };
const query = {
  select() { return this; },
  is() { return this; },
  delete() { return this; },
  eq() { return this; },
  in() { return Promise.resolve({ data: [{ id: "char", owner: owned ? "user" : "someone" }], error: null }); },
  insert() { return this; },
  single() { return Promise.resolve({ data: { id: "char" }, error: null }); },
  maybeSingle() { return Promise.resolve({ data: { render_path: "existing-render.png" }, error: null }); },
  then(resolvePromise) { return Promise.resolve({ error: null }).then(resolvePromise); },
};
const db = {
  from: () => query,
  storage: { from: () => ({ upload: async () => { uploads++; return { error: null }; }, remove: async () => ({ error: null }) }) },
  rpc: async (name, args) => {
    rpcCalls.push({ name, args });
    if (name === "credit_status") return { data: creditStatus, error: null };
    return { data: "generation", error: rpcError };
  },
};
const queue = { enqueue: async () => {} };
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "next/server") return { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) }, after: () => {} };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user && { user_metadata: { agreements: { age14: true, terms: true, privacy: true } }, ...user } };
  if (name === "@/lib/supabase/server") return { serverSupabase: () => db, REF_BUCKET: "refs" };
  if (name === "@/lib/storage/images") return {
    uploadImage: (bucket, ...args) => db.storage.from(bucket).upload(...args),
    removeImages: (bucket, paths) => db.storage.from(bucket).remove(paths),
  };
  if (name === "@/lib/server/character-access") return { sharedCharacters: async (_sb, userId, ids) => shared.filter((c) => c.user === userId && ids.includes(c.id)) };
  if (name === "@/lib/analytics/server") return { trackServer: () => {} };
  if (name === "@/lib/providers") return { adapters: { google: {}, openai: {} } };
  if (name === "@/lib/jobs/qstash") return { qstashConfigured: () => qstash, makeQstashQueue: () => queue };
  if (name === "@/lib/jobs/demo") return { demoQueue: queue };
  if (name === "@/lib/demo") return { isDemoMode: async () => demo };
  if (name === "@/types/pose") return { figureLayoutSchema: require("zod").z.any(), parsePoseState: () => ({}) };
  if (name === "@/types/character") return { characterMetaSchema: { parse: () => ({}) } };
  if (name === "@/lib/generation/figures") return { characterIdsFromPose: () => ["char"], unassignedFigureIds: () => [] };
  if (name === "@/lib/utils") return { dataUrlToBuffer: () => ({ mime: "image/png", buffer: Buffer.from("x") }) };
  return load.call(this, name, ...args);
};

const quota = require("../app/api/quota/route.ts");
const pose = require("../app/api/generate/route.ts");
const concept = require("../app/api/characters/from-concept/route.ts");
const poseRequest = (provider = "openai") => ({ json: async () => ({ provider, poseRenderDataUrl: "data:image/png;base64,eA==" }), nextUrl: { origin: "http://localhost" } });
const conceptRequest = (provider = "openai") => {
  const form = new FormData();
  form.set("file", new File(["x"], "rough.png", { type: "image/png" }));
  form.set("name", "test");
  form.set("provider", provider);
  return { formData: async () => form, nextUrl: { origin: "http://localhost" } };
};

test("without the QStash queue requests are rejected before uploads or reservations, while demo remains usable", async () => {
  qstash = false;
  user = { id: "user" }; rpcCalls = []; uploads = 0; owned = true;
  try {
    for (const response of [await pose.POST(poseRequest()), await concept.POST(conceptRequest())]) {
      assert.equal(response.status, 503);
      assert.equal(response.body.code, "GENERATION_UNAVAILABLE");
    }
    assert.equal(uploads, 0);
    assert.equal(rpcCalls.length, 0);
    demo = true;
    assert.equal((await pose.POST(poseRequest())).status, 202);
    assert.equal((await concept.POST(conceptRequest())).status, 202);
  } finally {
    demo = false;
    qstash = true;
  }
});

test("Gemini was removed: new pose and concept requests for it are rejected before any work", async () => {
  user = { id: "user" }; rpcCalls = []; uploads = 0; owned = true;
  for (const response of [await pose.POST(poseRequest("google")), await concept.POST(conceptRequest("google"))]) {
    assert.equal(response.status, 400);
    assert.equal(response.body.error, "지금 고를 수 없는 AI 모델이에요. 새로고침한 뒤 다시 시도해 주세요.");
  }
  assert.equal(uploads, 0);
  assert.equal(rpcCalls.length, 0);
});

test("unauthenticated requests are rejected before database access", async () => {
  user = null; rpcCalls = [];
  assert.equal((await quota.GET()).status, 401);
  assert.equal((await pose.POST(poseRequest())).status, 401);
  assert.equal((await concept.POST(conceptRequest())).status, 401);
  assert.equal(rpcCalls.length, 0);
});

test("the beta is over: quota reports the DB plan and both jobs are metered for the signed-in owner", async () => {
  user = { id: "user", email: "ordinary@example.com" }; rpcCalls = []; owned = true;
  const status = await quota.GET();
  assert.deepEqual(status.body, creditStatus);
  assert.deepEqual(rpcCalls, [{ name: "credit_status", args: { p_owner: "user" } }]);
  rpcCalls = [];
  assert.equal((await pose.POST(poseRequest())).status, 202);
  assert.equal((await concept.POST(conceptRequest())).status, 202);
  assert.deepEqual(rpcCalls.map((call) => [call.name, call.args.p_kind, call.args.p_owner, call.args.p_unlimited]), [
    ["enqueue_metered_generation", "pose", "user", false],
    ["enqueue_metered_generation", "concept", "user", false],
  ]);
});

test("only demo mode asks the DB to skip charging", async () => {
  user = { id: "user" }; rpcCalls = []; owned = true; demo = true;
  try {
    await pose.POST(poseRequest());
    await concept.POST(conceptRequest());
  } finally { demo = false; }
  assert.deepEqual(rpcCalls.map((call) => call.args.p_unlimited), [true, true]);
});

test("running out of credits returns 402 QUOTA_EXCEEDED from both generation APIs", async () => {
  user = { id: "user" }; rpcCalls = []; owned = true;
  rpcError = { message: "INSUFFICIENT_CREDITS" };
  try {
    for (const response of [await pose.POST(poseRequest()), await concept.POST(conceptRequest())]) {
      assert.equal(response.status, 402);
      assert.equal(response.body.code, "QUOTA_EXCEEDED");
    }
  } finally {
    rpcError = null;
  }
});

test("metering does not bypass character ownership", async () => {
  user = { id: "user" }; rpcCalls = []; owned = false;
  assert.equal((await pose.POST(poseRequest())).status, 404);
  assert.equal(rpcCalls.length, 0);
});

test("another member's character is accepted only while this member may use it, and the work goes to this member's folder", async () => {
  user = { id: "user" }; rpcCalls = []; owned = false;
  try {
    shared = [{ user: "someone-else", id: "char" }];
    assert.equal((await pose.POST(poseRequest())).status, 404);
    assert.equal(rpcCalls.length, 0);
    shared = [{ user: "user", id: "char" }];
    assert.equal((await pose.POST(poseRequest())).status, 202);
    const [{ args }] = rpcCalls;
    assert.equal(args.p_owner, "user");
    assert.match(args.p_render_path, /^user\//);
  } finally {
    shared = []; owned = true;
  }
});

test("both generation APIs return a clear conflict for an occupied slot", async () => {
  user = { id: "user" }; rpcCalls = []; owned = true;
  rpcError = { message: "GENERATION_IN_PROGRESS" };
  try {
    for (const response of [await pose.POST(poseRequest()), await concept.POST(conceptRequest())]) {
      assert.equal(response.status, 409);
      assert.equal(response.body.code, "GENERATION_IN_PROGRESS");
    }
  } finally {
    rpcError = null;
  }
});

test("hourly generation limits are distinct from credit exhaustion", async () => {
  user = { id: "user" }; rpcCalls = []; owned = true;
  rpcError = { message: "HOURLY_GENERATION_LIMIT" };
  try {
    for (const response of [await pose.POST(poseRequest()), await concept.POST(conceptRequest())]) {
      assert.equal(response.status, 429);
      assert.equal(response.body.code, "HOURLY_GENERATION_LIMIT");
    }
  } finally {
    rpcError = null;
  }
});
