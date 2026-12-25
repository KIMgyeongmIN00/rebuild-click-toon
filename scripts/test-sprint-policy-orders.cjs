/* eslint-disable @typescript-eslint/no-require-imports */
// Synthetic order API, no real session, payment, DB or environment secrets.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.resolve(__dirname, "..", name.slice(2)) : name, ...args);
};
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText, filename);
let response, calls, refunds;
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => ({ id: "member", user_metadata: { agreements: { age14: true, terms: true, privacy: true } } }) };
  if (name === "@/lib/supabase/server") return { serverSupabase: () => ({
    rpc: async (fn, params) => { calls.push({fn, params}); return response; },
  }) };
  if (name === "@/lib/payments/payapp") return {
    payAppConfig: () => ({}), paymentsOpenFor: () => true, verifyFeedback: () => true,
    PAY_STATE: { paid: "4" },
    cancelPayment: async () => { refunds++; return { ok: false }; },
  };
  return load.call(this, name, ...args);
};
const { POST } = require("../app/api/payments/payapp/orders/route.ts");
const request = (extra = {}) => POST({json: async () => ({ planId: "basic", agreed: true, ...extra })});
test.beforeEach(() => { calls = []; refunds = 0; });
test("PAY-01 refuses supplied account, amounts, non-paid plan or missing consent before RPC", async () => {
  for (const body of [{price:1}, {credits:5}, {owner:"x"}, {planId:"admin"}, {agreed:false}]) {
    assert.equal((await request(body)).status, 400);
  }
  assert.equal(calls.length, 0);
});
test("PAY-01 orders in one RPC, using only the authenticated account and DB-approved amount", async () => {
  response = {data:{price:42000, name:"Basic"}};
  const res = await request({version:"current"});
  assert.equal(res.status, 200);
  assert.equal((await res.json()).params.price, "42000");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].fn, "create_payapp_order");
  assert.equal(calls[0].params.p_owner, "member");
  assert.equal(calls[0].params.p_version, "current");
});
test("PAY-01 legacy checkout is pinned to its original quote and rejects drift, active and admin", async () => {
  for (const message of ["PLAN_CHANGED","PLAN_ACTIVE","ADMIN_PLAN_ACTIVE"]) {
    response = {error:{message}};
    const res = await request();
    assert.equal(res.status, 409);
    assert.equal((await res.json()).code, message);
    assert.equal(calls.at(-1).params.p_version, "basic:39000:1000:20:10:Basic");
  }
});
test("catalog exposes only public paid offers and valid generation prices", async () => {
  const {GET} = require("../app/api/payments/plans/route.ts");
  response = {data:{cost:21,conceptCost:11,plans:[
    {id:"basic",name:"Basic",price:40000,credits:1200,version:"v2",privateData:"omit"},
    {id:"admin",name:"admin",price:1,credits:1,version:"internal"},
  ]}};
  const res = await GET();
  const catalog = await res.json();
  assert.equal(catalog.cost, 21);
  assert.equal(catalog.plans.length, 1);
  assert.equal(catalog.plans[0].credits, 1200);
  assert.equal(catalog.plans[0].privateData, undefined);
  response.data.cost = 0;
  assert.equal((await GET()).status, 503);
});

test("verified payment rejects bad amounts, asks once for cancellation and keeps provider fields out of logs", async (t) => {
  const feedback = require("../app/api/payments/payapp/feedback/route.ts");
  const send = (price) => feedback.POST({text: async () => new URLSearchParams({
    var1: "pa_" + "a".repeat(32), mul_no: "test-provider-id", pay_state: "4", price,
  }).toString()});
  for (const price of ["", "NaN", "0", "1.5"]) assert.equal((await send(price)).status, 400);
  assert.equal(calls.length, 0);
  const logs = [];
  for (const method of ["warn","error"]) t.mock.method(console, method, (...args) => logs.push(args));
  for (const data of ["needs_refund","refund_pending","already_paid"]) {
    response = {data};
    assert.equal(await (await send("39000")).text(), "SUCCESS");
  }
  assert.equal(refunds, 1);
  assert.doesNotMatch(JSON.stringify(logs), /test-provider-id|pa_aaaa/);
});

test("HTTP retries transient completion failures, acknowledges a permanent amount mismatch", async (t) => {
  t.mock.method(console, "error", () => {});
  const { POST } = require("../app/api/payments/payapp/feedback/route.ts");
  const send = () => POST({text: async () => new URLSearchParams({
    var1: "pa_" + "b".repeat(32), mul_no: "test-provider-id", pay_state: "4", price: "39000",
  }).toString()});
  response = {error:{message:"temporary"}};
  assert.equal((await send()).status, 500);
  response = {error:{message:"PRICE_MISMATCH"}};
  assert.equal(await (await send()).text(), "SUCCESS");
  assert.equal(refunds, 0);
});

test("payment failures that need a person reach the error reporter with fixed labels only", async (t) => {
  t.mock.method(console, "error", () => {});
  const reporting = require("../lib/observability/report.ts");
  const { POST } = require("../app/api/payments/payapp/feedback/route.ts");
  const send = () => POST({text: async () => new URLSearchParams({
    var1: "pa_" + "c".repeat(32), mul_no: "test-provider-id", pay_state: "4", price: "39000",
  }).toString()});
  const seen = [];
  reporting.setErrorSink((item) => seen.push(item));
  try {
    for (const next of [{data:"needs_refund"}, {error:{message:"PRICE_MISMATCH pa_cccc"}}, {error:{message:"temporary"}}, {data:"paid"}]) {
      response = next;
      await send();
    }
  } finally { reporting.setErrorSink(null); }
  assert.deepEqual(seen.map(({tags}) => tags.operation), ["payment.auto_refund", "payment.complete_rejected", "payment.complete"]);
  assert.doesNotMatch(JSON.stringify(seen), /test-provider-id|pa_|PRICE_MISMATCH/);
});
