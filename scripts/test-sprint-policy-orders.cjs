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
let response, calls, refunds, cancels, cancelOk, byName;
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => ({ id: "member", user_metadata: { agreements: { age14: true, terms: true, privacy: true } } }) };
  if (name === "@/lib/supabase/server") return { serverSupabase: () => ({
    rpc: async (fn, params) => { calls.push({fn, params}); if (byName?.[fn]) return byName[fn]; return fn === "record_payapp_notice" ? {} : response; },
  }) };
  if (name === "@/lib/payments/payapp") return {
    payAppConfig: () => ({}), paymentsOpenFor: () => true, verifyFeedback: () => true,
    PAY_STATE: { requested: "1", paid: "4", canceled: new Set(["9"]), partialCancel: new Set(["70"]) },
    cancelPayment: async (...args) => { refunds++; cancels.push(args.slice(1)); return { ok: cancelOk }; },
  };
  return load.call(this, name, ...args);
};
const { POST } = require("../app/api/payments/payapp/orders/route.ts");
const request = (extra = {}) => POST({json: async () => ({ planId: "basic", agreed: true, ...extra })});
test.beforeEach(() => { calls = []; refunds = 0; cancels = []; cancelOk = false; byName = null; });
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

const NOTICE_ID = "pa_" + "d".repeat(32);
const notify = (fields) => require("../app/api/payments/payapp/feedback/route.ts").POST({text: async () => new URLSearchParams({
  var1: NOTICE_ID, mul_no: "test-provider-id", price: "39000", ...fields,
}).toString()});

test("PayApp's question before payment gets SUCCESS only for an order the DB accepts", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  response = {data: "ok"};
  assert.equal(await (await notify({pay_state: "1"})).text(), "SUCCESS");
  assert.deepEqual(calls[0], {fn: "check_payapp_request", params: {p_order_id: NOTICE_ID, p_price: 39000, p_mul_no: "test-provider-id"}});
  for (const data of ["ACCOUNT_DELETED", "ORDER_NOT_PENDING", "PRICE_MISMATCH", "ORDER_NOT_FOUND", "PLAN_ACTIVE", null]) {
    response = {data};
    assert.equal(await (await notify({pay_state: "1"})).text(), "FAIL", String(data));
  }
  response = {error: {message: "down"}};
  assert.equal((await notify({pay_state: "1"})).status, 500);
  calls = []; response = {data: "PRICE_MISMATCH"};
  await notify({pay_state: "1", price: "abc"});
  assert.equal(calls[0].params.p_price, null);
});

test("a payment after leaving is acknowledged and reported, never refunded automatically", async (t) => {
  t.mock.method(console, "error", () => {});
  const reporting = require("../lib/observability/report.ts");
  const seen = [];
  reporting.setErrorSink((item) => seen.push(item));
  try {
    response = {data: "account_deleted"};
    assert.equal(await (await notify({pay_state: "4"})).text(), "SUCCESS");
  } finally { reporting.setErrorSink(null); }
  assert.equal(refunds, 0);
  assert.deepEqual(seen.map(({tags}) => tags.operation), ["payment.paid_after_leaving"]);
});

test("a second transaction is kept, and a partial cancel finds the original payment", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "warn", () => {});
  const recorded = () => calls.find(({fn}) => fn === "record_payapp_notice").params;
  response = {error: {message: "ORDER_ALREADY_PAID_OTHER"}};
  await notify({pay_state: "4", mul_no: "second"});
  assert.deepEqual([recorded().p_mul_no, recorded().p_outcome], ["second", "ORDER_ALREADY_PAID_OTHER"]);
  calls = []; response = {data: "paid_canceled"};
  await notify({pay_state: "70", mul_no: "partial", orig_mul_no: "original", price: "10000"});
  assert.equal(calls.find(({fn}) => fn === "cancel_payapp_order").params.p_mul_no, "original");
  assert.deepEqual([recorded().p_mul_no, recorded().p_orig_mul_no, recorded().p_price], ["partial", "original", 10000]);
  calls = [];
  await notify({pay_state: "9", mul_no: "full"});
  assert.equal(calls.find(({fn}) => fn === "cancel_payapp_order").params.p_mul_no, "full");
});

const OLD_ORDER = "pa_" + "e".repeat(32);
const reopen = () => request({version: "current", replaces: OLD_ORDER});
const names = () => calls.map(({fn}) => fn);

test("reopening cancels the unpaid request first, closes the old order, then makes a new one", async () => {
  cancelOk = true;
  byName = { begin_payapp_reopen: {data: {status: "pending", mulNos: ["101", "102"]}}, finish_payapp_reopen: {data: "canceled"} };
  response = {data: {price: 39000, name: "Basic"}};
  const res = await reopen();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.notEqual(body.orderId, OLD_ORDER);
  assert.equal(body.params.var1, body.orderId);
  assert.deepEqual(names(), ["begin_payapp_reopen", "finish_payapp_reopen", "create_payapp_order"]);
  assert.deepEqual(calls[0].params, {p_owner: "member", p_order_id: OLD_ORDER});
  // No partial amount, unpaid requests only: this must never refund a finished payment.
  assert.deepEqual(cancels.map(([mulNo, , amount, unpaidOnly]) => [mulNo, amount, unpaidOnly]), [["101", undefined, true], ["102", undefined, true]]);
});

test("reopening makes no second order when the first may be paid or is not mine", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  const conflict = async () => { const res = await reopen(); assert.equal(res.status, 409); assert.equal((await res.json()).code, "PREVIOUS_PAYMENT"); };
  byName = { begin_payapp_reopen: {data: {status: "pending", mulNos: ["101"]}} };
  await conflict();
  assert.deepEqual(names(), ["begin_payapp_reopen"]);
  byName = { begin_payapp_reopen: {data: {status: "paid", mulNos: []}} };
  await conflict();
  byName = { begin_payapp_reopen: {data: {status: "pending", mulNos: []}}, finish_payapp_reopen: {data: "paid"} };
  await conflict();
  byName = { begin_payapp_reopen: {error: {message: "ORDER_NOT_FOUND"}} };
  assert.equal((await reopen()).status, 503);
  assert.ok(!names().includes("create_payapp_order"));
  assert.equal((await request({replaces: "other"})).status, 400);
});
