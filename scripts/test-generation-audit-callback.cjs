const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
let calls = [];
let authorized = false;
let auditFails = false;
const oldLoad = Module._load;
Module._load = function (name, ...args) {
  const mocks = {
    "@/lib/crypto/hmac": { verifySignature: () => authorized },
    "@/lib/generation/finalize": { markDone: async () => calls.push("done"), markFailed: async () => calls.push("failed") },
    "@/lib/generation/provider-audit": { recordProviderAudit: async () => { calls.push("audit"); if (auditFails) throw new Error("secret must not be logged"); } },
  };
  return name in mocks ? mocks[name] : oldLoad.call(this, name, ...args);
};
const { NextRequest } = require("next/server");
const { POST } = require("../app/api/generations/[id]/callback/route.ts");
process.env.WORKER_CALLBACK_SECRET = "test-secret";
function request() {
  return POST(new NextRequest("http://localhost/test", {
    method: "POST", headers: { "x-worker-role": "worker", "x-timestamp": String(Date.now()), "x-signature": "test" },
    body: JSON.stringify({ status: "done", result_path: "result", model: "test", provider_audit: {} }),
  }), { params: Promise.resolve({ id: "generation-id" }) });
}

test("unauthenticated callback cannot complete or write audit", async () => {
  calls = []; authorized = false;
  assert.equal((await request()).status, 401);
  assert.deepEqual(calls, []);
});

test("audit outage does not re-execute successful paid generation", async () => {
  calls = []; authorized = true; auditFails = true;
  const original = console.error;
  const logs = [];
  console.error = (...args) => logs.push(args);
  try {
    assert.equal((await request()).status, 200);
    assert.deepEqual(calls, ["done", "audit"]);
    assert.equal(JSON.stringify(logs).includes("secret must not be logged"), false);
  } finally { console.error = original; auditFails = false; }
});
