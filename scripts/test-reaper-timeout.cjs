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

const calls = [];
let broken = false;
async function rpc(name, args) {
  calls.push([name, args]);
  if (name === "generation_reap_candidates") return { data: [{ id: "a" }, { id: "b" }, { id: "c" }] };
  assert.equal(name, "fail_generation_atomic");
  if (broken && args.p_generation === "a") return { error: new Error("rollback") };
  return { data: args.p_generation === "b" ? [] : [{ id: args.p_generation }] };
}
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
    "@/lib/supabase/server": { serverSupabase: () => ({ rpc }) },
  };
  return name in mocks ? mocks[name] : load.call(this, name, ...args);
};
const { POST } = require("../app/api/jobs/reap/route.ts");

const signedRequest = () => POST({
  text: async () => "{}", headers: new Headers({ "upstash-signature": "signed" }), nextUrl: { origin: "http://localhost" },
});

test("reaper uses the DB timeout check and counts only rows that transitioned", async () => {
  calls.length = 0;
  const response = await signedRequest();
  assert.deepEqual(response, { body: { reaped: 2 }, status: 200 });
  assert.deepEqual(calls.slice(1), ["a", "b", "c"].map((p_generation) => [
    "fail_generation_atomic", { p_generation, p_message: null, p_reap: true },
  ]));
});

test("one rolled-back refund does not strand the batch and requests delivery retry", async () => {
  calls.length = 0;
  broken = true;
  try {
    const response = await signedRequest();
    assert.equal(response.status, 500);
    assert.equal(calls.length, 4);
    assert.equal(calls.at(-1)[1].p_generation, "c");
    assert.ok(!JSON.stringify(response.body).includes("rollback"));
  } finally { broken = false; }
});

test("reaper refuses calls without a valid QStash signature", async () => {
  const unsigned = await POST({ text: async () => "{}", headers: new Headers({ "x-worker-role": "worker" }), nextUrl: { origin: "http://localhost" } });
  assert.equal(unsigned.status, 401);
  signed = false;
  const forged = await POST({ text: async () => "{}", headers: new Headers({ "upstash-signature": "forged" }), nextUrl: { origin: "http://localhost" } });
  assert.equal(forged.status, 401);
  signed = true;
});
