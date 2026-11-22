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

let cutoff;
const query = {
  update() { return this; },
  in() { return this; },
  lt(field, value) { assert.equal(field, "updated_at"); cutoff = value; return this; },
  is() { return this; },
  select() { return Promise.resolve({ data: [], error: null }); },
};
let signed = true;
const load = Module._load;
Module._load = function (name, ...args) {
  const mocks = {
    "next/server": { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) }, after: () => {} },
    "@/lib/analytics/generation": { trackGenerationOutcome: () => {} },
    // Signature checks themselves are covered in test-qstash-jobs.cjs.
    "@/lib/jobs/qstash": { QSTASH_REAP_PATH: "/api/jobs/reap", qstashConfigured: () => true, verifyQstashRequest: async () => signed },
    "@/lib/supabase/server": { serverSupabase: () => ({ from: () => query }) },
  };
  return name in mocks ? mocks[name] : load.call(this, name, ...args);
};
const { POST } = require("../app/api/jobs/reap/route.ts");

test("reaper only marks jobs stuck for 150 minutes", async () => {
  const start = Date.now();
  const response = await POST({ text: async () => "{}", headers: new Headers({ "upstash-signature": "signed" }), nextUrl: { origin: "http://localhost" } });
  assert.equal(response.status, 200);
  const age = start - Date.parse(cutoff);
  assert.ok(age >= 150 * 60_000 - 1000 && age <= 150 * 60_000);
});

test("reaper refuses calls without a valid QStash signature", async () => {
  const unsigned = await POST({ text: async () => "{}", headers: new Headers({ "x-worker-role": "worker" }), nextUrl: { origin: "http://localhost" } });
  assert.equal(unsigned.status, 401);
  signed = false;
  const forged = await POST({ text: async () => "{}", headers: new Headers({ "upstash-signature": "forged" }), nextUrl: { origin: "http://localhost" } });
  assert.equal(forged.status, 401);
  signed = true;
});
