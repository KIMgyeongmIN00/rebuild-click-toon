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
const load = Module._load;
Module._load = function (name, ...args) {
  const mocks = {
    "next/server": { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) }, after: () => {} },
    "@/lib/analytics/generation": { trackGenerationOutcome: () => {} },
    "@/lib/crypto/hmac": { verifySignature: () => true },
    // The HMAC path (former Trigger.dev schedule) is exercised here; QStash in test-qstash-jobs.cjs.
    "@/lib/jobs/qstash": { QSTASH_REAP_PATH: "/api/jobs/reap", qstashConfigured: () => false, verifyQstashRequest: async () => false },
    "@/lib/supabase/server": { serverSupabase: () => ({ from: () => query }) },
  };
  return name in mocks ? mocks[name] : load.call(this, name, ...args);
};
const { POST } = require("../app/api/jobs/reap/route.ts");

test("reaper gives both 60-minute attempts and 30 minutes of slack", async () => {
  const secret = process.env.WORKER_CALLBACK_SECRET;
  process.env.WORKER_CALLBACK_SECRET = "test-only";
  const start = Date.now();
  try {
    const response = await POST({
      text: async () => "{}",
      headers: new Headers({ "x-worker-role": "worker", "x-timestamp": String(start), "x-signature": "test" }),
    });
    assert.equal(response.status, 200);
    const age = start - Date.parse(cutoff);
    assert.ok(age >= 150 * 60_000 - 1000 && age <= 150 * 60_000);
  } finally {
    if (secret === undefined) delete process.env.WORKER_CALLBACK_SECRET; else process.env.WORKER_CALLBACK_SECRET = secret;
  }
});
