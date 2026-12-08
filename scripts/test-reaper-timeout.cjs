/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText, filename);

// One entry per reap query: the statuses it touches and its updated_at cutoff.
let reaps = [];
const query = {
  update() { reaps.push({}); return this; },
  in(field, value) { assert.equal(field, "status"); reaps.at(-1).statuses = value; return this; },
  lt(field, value) { assert.equal(field, "updated_at"); reaps.at(-1).cutoff = value; return this; },
  is() { return this; },
  select() { return Promise.resolve({ data: [], error: null }); },
};
let signed = true;
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/ui/friendly-error" || name === "@/lib/server/log") return require(require("node:path").join(__dirname, "..", `${name.slice(2)}.ts`));
  const mocks = {
    "next/server": { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) }, after: () => {} },
    "@/lib/server/account-object-cleanup": { reapAccountObjects: async () => {} },
    "@/lib/rag/index-queue": { dispatchVisualIndexJobs: async () => ({ skipped: "disabled" }) },
    "@/lib/rag/pose-example-index": { dispatchPoseExampleJobs: async () => ({ skipped: "disabled" }) },
    "@/lib/analytics/generation": { trackGenerationOutcome: () => {} },
    // Signature checks themselves are covered in test-qstash-jobs.cjs.
    "@/lib/jobs/qstash": { QSTASH_REAP_PATH: "/api/jobs/reap", qstashConfigured: () => true, verifyQstashRequest: async () => signed },
    "@/lib/supabase/server": { serverSupabase: () => ({ from: () => query }) },
  };
  return name in mocks ? mocks[name] : load.call(this, name, ...args);
};
const { POST } = require("../app/api/jobs/reap/route.ts");

test("reaper fails never-started jobs after 20 minutes and running ones after 150", async () => {
  reaps = [];
  const start = Date.now();
  const response = await POST({ text: async () => "{}", headers: new Headers({ "upstash-signature": "signed" }), nextUrl: { origin: "http://localhost" } });
  assert.equal(response.status, 200);
  const minutes = (reap) => (start - Date.parse(reap.cutoff)) / 60_000;
  assert.equal(reaps.length, 2);
  assert.deepEqual(reaps[0].statuses, ["queued"]);
  assert.ok(Math.abs(minutes(reaps[0]) - 20) < 0.05);
  assert.deepEqual(reaps[1].statuses, ["queued", "processing"]);
  assert.ok(Math.abs(minutes(reaps[1]) - 150) < 0.05);
});

test("reaper refuses calls without a valid QStash signature", async () => {
  const unsigned = await POST({ text: async () => "{}", headers: new Headers({ "x-worker-role": "worker" }), nextUrl: { origin: "http://localhost" } });
  assert.equal(unsigned.status, 401);
  signed = false;
  const forged = await POST({ text: async () => "{}", headers: new Headers({ "upstash-signature": "forged" }), nextUrl: { origin: "http://localhost" } });
  assert.equal(forged.status, 401);
  signed = true;
});
