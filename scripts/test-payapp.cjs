/* eslint-disable @typescript-eslint/no-require-imports */
// PayApp feedback verification: node --test scripts/test-payapp.cjs
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);

const env = { PAYAPP_USERID: "seller", PAYAPP_LINKKEY: "link-key", PAYAPP_LINKVAL: "link-val", PAYAPP_REQUESTKEY: "request-key", APP_URL: "https://app.example.test/" };
Object.assign(process.env, env);
const { payAppConfig, verifyFeedback, PAY_STATE } = require("../lib/payments/payapp.ts");

function signed(overrides = {}) {
  const responsedate = "2026-11-27 12:00:00";
  const hash = crypto.createHash("sha256").update(`seller${responsedate}request-key`).digest("hex");
  return new URLSearchParams({ userid: "seller", linkkey: "link-key", linkval: "link-val", responsedate, hash, pay_state: "4", mul_no: "1234", price: "39000", var1: "pa_x", ...overrides });
}

test("config needs every key and a full app URL", () => {
  const config = payAppConfig();
  assert.equal(config.appUrl, "https://app.example.test");
  assert.equal(config.shopname, "클릭툰");
  delete process.env.PAYAPP_REQUESTKEY;
  assert.equal(payAppConfig(), null);
  process.env.PAYAPP_REQUESTKEY = env.PAYAPP_REQUESTKEY;
});

test("a correctly signed feedback call passes, in either hash case", () => {
  const config = payAppConfig();
  assert.equal(verifyFeedback(signed(), config), true);
  const upper = signed();
  upper.set("hash", upper.get("hash").toUpperCase());
  assert.equal(verifyFeedback(upper, config), true);
});

test("any wrong seller id, link key, link value or hash is rejected", () => {
  const config = payAppConfig();
  for (const field of ["userid", "linkkey", "linkval", "hash"]) {
    assert.equal(verifyFeedback(signed({ [field]: "forged" }), config), false, field);
  }
  const missing = signed();
  missing.delete("hash");
  assert.equal(verifyFeedback(missing, config), false);
  // Changing the date without knowing the 결제 KEY breaks the hash.
  assert.equal(verifyFeedback(signed({ responsedate: "2026-11-27 12:00:01" }), config), false);
});

test("pay states", () => {
  assert.equal(PAY_STATE.paid, "4");
  for (const state of ["8", "9", "32", "64"]) assert.ok(PAY_STATE.canceled.has(state));
  assert.ok(!PAY_STATE.canceled.has("4"));
});

test("cancelmode=ready is sent only when an unpaid request is being replaced", async (t) => {
  const { cancelPayment } = require("../lib/payments/payapp.ts");
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => { sent.push(init.body); return new Response("state=1&errorMessage="); });
  assert.equal((await cancelPayment(payAppConfig(), "77", "reopen", undefined, true)).ok, true);
  await cancelPayment(payAppConfig(), "77", "refund");
  assert.deepEqual(sent.map((body) => [body.get("cancelmode"), body.get("partcancel"), body.get("mul_no")]), [["ready", "0", "77"], [null, "0", "77"]]);
});
