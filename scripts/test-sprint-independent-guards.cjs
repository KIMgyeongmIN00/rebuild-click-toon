/* eslint-disable @typescript-eslint/no-require-imports */
// 스프린트 B·C·H·E·F 독립 수용 테스트 — 서버 경계: 실패 처리 오류 전파, 주문 입력과 동의,
// 본인·관리자·서명 가드, 수집 동의. 실제 라우트·모듈을 불러 메모리 대역으로 실행한다.
// 네트워크는 열지 않는다(fetch는 기록만 하는 대역). 배경: docs/rebuild/common/sprint-independent.md
//
//   SPRINT_MODE  (없음) 현행·목표 모두의 고정 계약 / baseline 128dad5 결함 관측 / accept 목표 계약
//   SPRINT_FAIL_RPC  종료 RPC 이름(기본 fail_generation_atomic)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash } = require("node:crypto");
const ts = require("typescript");

const MODE = process.env.SPRINT_MODE || "";
const FAIL_RPC = process.env.SPRINT_FAIL_RPC || "fail_generation_atomic";
const REPO = path.join(__dirname, "..");
const pin = (name, fn) => test(`[고정] ${name}`, fn);
const accept = (name, fn) => test(`[목표] ${name}`, { skip: MODE === "accept" ? false : "SPRINT_MODE=accept에서 실행" }, fn);
const baseline = (name, fn) => test(`[기준선] ${name}`, { skip: MODE === "baseline" ? false : "SPRINT_MODE=baseline에서 실행" }, fn);

// ── 대역 ─────────────────────────────────────────────────────────────────────
/** Supabase 클라이언트 대역. 모든 호출을 기록하고 resolve(call)이 돌려준 값을 응답으로 쓴다. */
function fakeDb(resolve = () => undefined) {
  const calls = [];
  const answer = (call) => { calls.push(call); return resolve(call) ?? { data: null, error: null }; };
  return {
    calls,
    writes: () => calls.filter((call) => call.op !== "select"),
    from(table) {
      const call = { table, op: "select", filters: [], payload: null };
      let result;
      const finish = () => (result ??= answer(call));
      const chain = new Proxy({}, { get(_, prop) {
        if (typeof prop === "symbol") return undefined;
        if (prop === "then") return (done, failed) => Promise.resolve().then(finish).then(done, failed);
        if (["insert", "update", "delete", "upsert"].includes(prop)) return (payload) => { call.op = prop; call.payload = payload; return chain; };
        if (prop === "single" || prop === "maybeSingle") return async () => finish();
        return (...args) => { call.filters.push([prop, ...args]); return chain; };
      } });
      return chain;
    },
    async rpc(name, args) { return answer({ table: `rpc:${name}`, op: "rpc", name, args }); },
  };
}
const filtered = (call, field, value) => call.filters.some(([kind, key, expected]) => kind === "eq" && key === field && expected === value);

class FakeResponse {
  constructor(body, init) { this.body = body; this.status = init?.status ?? 200; this.headers = init?.headers ?? {}; }
  static json(body, init) { return new FakeResponse(body, init); }
  static redirect(url, status) { return new FakeResponse(null, { status, headers: { location: String(url) } }); }
}

/**
 * 저장소의 .ts를 실제로 불러온다. mocks에 있는 이름만 대역으로 바꾸고, 그 밖의 "@/…"와 상대 경로는
 * 진짜 파일을 같은 방식으로 읽는다. 모든 모듈이 하나의 격리 컨텍스트(env·fetch·시계)를 공유한다.
 */
function world({ mocks = {}, env = {}, now = () => Date.now() } = {}) {
  const sent = []; const logs = []; const afterTasks = [];
  const clock = { now };
  class FakeDate extends Date { static now() { return clock.now(); } }
  const record = (level) => (...args) => logs.push([level, ...args]);
  const context = vm.createContext({
    process: { env: { NODE_ENV: "test", ...env } },
    console: { error: record("error"), warn: record("warn"), info: record("info"), log: record("log") },
    fetch: async (url, init) => { sent.push({ url: String(url), init }); return { ok: true, status: 200, json: async () => ({ status: 1 }), text: async () => "state=1" }; },
    Date: FakeDate, AbortSignal, URL, URLSearchParams, Buffer, Headers, Response, setTimeout, clearTimeout, Promise,
  });
  const cache = new Map();
  const base = {
    "next/server": { NextResponse: FakeResponse, after: (task) => { afterTasks.push(task); } },
    ...mocks,
  };
  const fileFor = (stem) => [".ts", ".tsx", "/index.ts"].map((suffix) => stem + suffix).find((file) => fs.existsSync(file));
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const mod = { exports: {} }; cache.set(file, mod);
    const need = (name) => {
      if (name in base) return base[name];
      const stem = name.startsWith("@/") ? path.join(REPO, name.slice(2)) : name.startsWith(".") ? path.resolve(path.dirname(file), name) : null;
      if (!stem) return require(name);
      const found = fileFor(stem);
      if (!found) throw new Error(`${path.relative(REPO, file)}가 찾는 ${name} 없음`);
      return load(found);
    };
    const js = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    vm.runInContext(`(function (exports, require, module) {${js}\n})`, context, { filename: file })(mod.exports, need, mod);
    return mod.exports;
  }
  return { load: (relative) => load(path.join(REPO, relative)), sent, logs, afterTasks, clock, context, mocks: base };
}

const USER = { id: "11111111-1111-4111-8111-111111111111", email: "member@example.invalid", app_metadata: {}, user_metadata: { agreements: { age14: true, terms: true, privacy: true } } };
const OTHER = "22222222-2222-4222-8222-222222222222";
const ROW = { id: "33333333-3333-4333-8333-333333333333", owner: USER.id, kind: "pose", provider: "openai",
  created_at: "2026-12-18T00:00:00.000Z", updated_at: "2026-12-18T00:00:05.000Z" };

// ── B · 실패 처리의 오류 전파와 단일 호출 ────────────────────────────────────
function finalizeWorld({ transitioned = [ROW], refundError = null } = {}) {
  const tracked = [];
  const db = fakeDb((call) => {
    if (call.table === "generations" && call.op === "update") return { data: transitioned, error: null };
    if (call.op === "rpc") return refundError ? { data: null, error: refundError } : { data: call.name === "credit_refund" ? null : transitioned, error: null };
  });
  const w = world({ mocks: {
    "@/lib/supabase/server": { serverSupabase: () => db },
    "@/lib/analytics/generation": { trackGenerationOutcome: async (...args) => { tracked.push(args); } },
  } });
  return { db, tracked, ...w.load("lib/generation/finalize.ts") };
}
const refundCalls = (db) => db.calls.filter((call) => call.op === "rpc" && ["credit_refund", FAIL_RPC].includes(call.name));

pin("markFailed: 실패로 전이된 행에만 반환을 요청하고 실패 이벤트를 한 번 보낸다", async () => {
  const hit = finalizeWorld();
  await hit.markFailed(ROW.id, "synthetic 429");
  assert.equal(refundCalls(hit.db).length, 1);
  assert.equal(refundCalls(hit.db)[0].args.p_generation, ROW.id);
  assert.deepEqual(hit.tracked.map((args) => [args[0].id, args[1]]), [[ROW.id, "failed"]]);

  const miss = finalizeWorld({ transitioned: [] }); // 이미 완료·실패한 작업에 온 늦은 통지
  await miss.markFailed(ROW.id, "late");
  assert.equal(miss.tracked.length, 0);
  assert.equal(miss.db.calls.filter((call) => call.name === "credit_refund").length, 0);
});

accept("markFailed: 상태 변경과 반환이 DB 호출 한 번이고, 그 호출의 오류는 호출자에게 전달된다", async () => {
  const ok = finalizeWorld();
  await ok.markFailed(ROW.id, "synthetic");
  assert.deepEqual(ok.db.writes().map((call) => call.table), [`rpc:${FAIL_RPC}`], "직접 UPDATE 뒤 별도 반환 호출이 남아 있다");
  const broken = finalizeWorld({ refundError: { message: "SYNTHETIC_REFUND_DOWN" } });
  await assert.rejects(() => broken.markFailed(ROW.id, "synthetic"), "반환 오류를 삼켰다");
  assert.equal(broken.tracked.length, 0, "반환이 확정되지 않았는데 실패 이벤트를 보냈다");
});

baseline("128dad5 markFailed: 반환 RPC 오류를 확인하지 않아 정상 종료하고 실패 이벤트까지 보낸다", async () => {
  const broken = finalizeWorld({ refundError: { message: "SYNTHETIC_REFUND_DOWN" } });
  await broken.markFailed(ROW.id, "synthetic");
  assert.deepEqual(broken.db.writes().map((call) => call.table), ["generations", "rpc:credit_refund"]);
  assert.equal(broken.tracked.length, 1);
});

function reapWorld({ signed = true, refundError = null } = {}) {
  let served = false;
  const db = fakeDb((call) => {
    if (call.table === "generations" && call.op === "update") { const data = served ? [] : [ROW]; served = true; return { data, error: null }; }
    if (call.name === "generation_reap_candidates") return { data: [{ id: ROW.id }], error: null };
    if (call.op === "rpc") return refundError ? { data: null, error: refundError } : { data: call.name === "credit_refund" ? null : [ROW], error: null };
  });
  const idle = async () => ({ skipped: "disabled" });
  const w = world({ mocks: {
    "@/lib/supabase/server": { serverSupabase: () => db },
    "@/lib/analytics/generation": { trackGenerationOutcome: async () => {} },
    "@/lib/server/account-object-cleanup": { reapAccountObjects: async () => {} },
    "@/lib/rag/index-queue": { dispatchVisualIndexJobs: idle },
    "@/lib/rag/pose-example-index": { dispatchPoseExampleJobs: idle },
    "@/lib/jobs/qstash": { QSTASH_REAP_PATH: "/api/jobs/reap", qstashConfigured: () => true, verifyQstashRequest: async () => signed,
      publishVisualIndexJob: idle, publishPoseExampleJob: idle },
  } });
  const { POST } = w.load("app/api/jobs/reap/route.ts");
  const call = () => POST({ text: async () => "", headers: { get: (name) => (name === "upstash-signature" ? "synthetic" : null) }, nextUrl: { origin: "https://app.example.invalid" } });
  return { db, call, w };
}

pin("회수 경로: 서명이 확인되지 않으면 401이고 DB에 손대지 않는다", async () => {
  const { db, call, w } = reapWorld({ signed: false });
  assert.equal((await call()).status, 401);
  assert.deepEqual([db.calls.length, w.afterTasks.length], [0, 0]);
});

pin("회수 경로: 서명된 호출은 대상 작업에 반환을 요청하고 건수를 답한다", async () => {
  const { db, call } = reapWorld();
  const response = await call();
  assert.deepEqual([response.status, response.body.reaped], [200, 1]);
  assert.deepEqual(refundCalls(db).map((item) => item.args.p_generation), [ROW.id]);
});

accept("회수 경로: 반환이 실패하면 성공으로 답하지 않고, 상태만 바꾸는 직접 UPDATE가 없다", async () => {
  const broken = reapWorld({ refundError: { message: "SYNTHETIC_REFUND_DOWN" } });
  assert.ok((await broken.call()).status >= 500, "반환 실패를 2xx로 답해 스케줄러가 알 수 없다");
  const ok = reapWorld();
  await ok.call();
  assert.equal(ok.db.calls.filter((item) => item.table === "generations" && item.op === "update").length, 0);
});

baseline("128dad5 회수 경로: 반환 RPC가 실패해도 200과 회수 건수를 답한다", async () => {
  const broken = reapWorld({ refundError: { message: "SYNTHETIC_REFUND_DOWN" } });
  const response = await broken.call();
  assert.deepEqual([response.status, response.body.reaped], [200, 1]);
});

// ── E·F · 주문 접수: 동의, 서버가 정하는 가격·수량 ───────────────────────────
const PAYAPP_ENV = { PAYAPP_USERID: "synthetic-seller", PAYAPP_LINKKEY: "synthetic-linkkey", PAYAPP_LINKVAL: "synthetic-linkval",
  PAYAPP_REQUESTKEY: "synthetic-requestkey", APP_URL: "https://app.example.invalid", PAYAPP_OPEN: "all" };

function ordersWorld({ user = USER, plan = { price_krw: 39000, monthly_credits: 1000 }, env = {} } = {}) {
  const db = fakeDb((call) => {
    if (call.table === "user_plans") return { data: { plan_id: "free" }, error: null };
    if (call.table === "plans") return { data: plan, error: null };
    if (call.name === "active_paid_order") return { data: null, error: null };
    // F의 주문 RPC 대역: 서버 카탈로그 값만 돌려준다(버전 대조는 DB 테스트의 몫).
    if (call.name === "create_payapp_order") return { data: { id: call.args.p_plan, name: "Basic", price: plan.price_krw, credits: plan.monthly_credits, version: "synthetic" }, error: null };
  });
  const w = world({ env: { ...PAYAPP_ENV, ...env }, mocks: {
    "@/lib/supabase/server": { serverSupabase: () => db },
    "@/lib/supabase/session": { getSessionUser: async () => user },
  } });
  const { POST } = w.load("app/api/payments/payapp/orders/route.ts");
  const send = (body) => POST({ json: async () => body });
  const orderWrites = () => db.calls.filter((call) => (call.table === "payment_orders" && call.op === "insert") || call.name === "create_payapp_order");
  return { db, send, orderWrites, w };
}

pin("주문 접수: 로그인하지 않으면 401, 결제가 닫힌 계정은 503 — 어느 쪽도 주문을 만들지 않는다", async () => {
  const anonymous = ordersWorld({ user: null });
  assert.equal((await anonymous.send({ planId: "basic", agreed: true })).status, 401);
  assert.equal(anonymous.db.calls.length, 0);
  const closed = ordersWorld({ env: { PAYAPP_OPEN: "", PAYAPP_TESTERS: "tester@example.invalid" } });
  assert.equal((await closed.send({ planId: "basic", agreed: true })).status, 503);
  assert.equal(closed.orderWrites().length, 0);
});

pin("주문 접수: 약관 동의가 정확히 true가 아니면 400이고 서버가 대신 동의하지 않는다", async () => {
  for (const body of [{ planId: "basic" }, { planId: "basic", agreed: false }, { planId: "basic", agreed: "true" },
    { planId: "basic", agreed: 1 }, { planId: "basic", agreed: null }, null]) {
    const hit = ordersWorld();
    assert.equal((await hit.send(body)).status, 400, JSON.stringify(body));
    assert.equal(hit.orderWrites().length, 0, JSON.stringify(body));
  }
});

pin("주문 접수: 브라우저가 보낸 가격·수량·회원 ID는 받지 않는다", async () => {
  for (const extra of [{ price: 1 }, { amount: 1 }, { credits: 999999 }, { userId: OTHER }, { user_id: OTHER }, { owner: OTHER }]) {
    const hit = ordersWorld();
    assert.equal((await hit.send({ planId: "basic", agreed: true, ...extra })).status, 400, JSON.stringify(extra));
    assert.equal(hit.orderWrites().length, 0);
  }
  const unknown = ordersWorld();
  assert.equal((await unknown.send({ planId: "admin", agreed: true })).status, 400);
  assert.equal(unknown.orderWrites().length, 0);
});

pin("주문 접수: 주문 행과 결제창 금액은 세션 회원과 서버 카탈로그에서만 나온다", async () => {
  for (const plan of [{ price_krw: 39000, monthly_credits: 1000 }, { price_krw: 39000, monthly_credits: 1100 }, { price_krw: 45000, monthly_credits: 1000 }]) {
    const hit = ordersWorld({ plan });
    const response = await hit.send({ planId: "basic", agreed: true });
    const writes = hit.orderWrites();
    if (response.status >= 400) { assert.equal(writes.length, 0, "거절하면서 주문을 남겼다"); continue; }
    assert.equal(writes.length, 1);
    assert.match(response.body.orderId, /^pa_[0-9a-f]{32}$/);
    assert.equal(response.body.params.var1, response.body.orderId);
    assert.equal(response.body.params.price, String(plan.price_krw), "결제창 금액이 서버 카탈로그와 다르다");
    assert.ok(response.body.params.feedbackurl.startsWith(`${PAYAPP_ENV.APP_URL}/`));
    const [write] = writes;
    if (write.op === "insert") {
      assert.deepEqual([write.payload.user_id, write.payload.amount, write.payload.credits, write.payload.status],
        [USER.id, plan.price_krw, plan.monthly_credits, "pending"]);
    } else {
      assert.equal(write.args.p_owner, USER.id);
      assert.ok(!Object.keys(write.args).some((key) => /price|amount|credit/i.test(key)), "가격·수량을 인자로 넘긴다");
    }
  }
});

// ── 본인 주문 조회 · 관리자 환불 · 결제 통지 서명 ────────────────────────────
const ORDER_ID = `pa_${"a".repeat(32)}`;
function lookupWorld(user) {
  const stored = { order_id: ORDER_ID, user_id: USER.id, provider: "payapp", pack_id: "basic", amount: 39000, credits: 1000, status: "paid",
    method: "card", approved_at: "2026-12-18T00:00:00.000Z", payment_key: "SYNTHETIC-PAYMENT-KEY" };
  const db = fakeDb((call) => {
    if (call.table !== "payment_orders") return undefined;
    const match = filtered(call, "order_id", stored.order_id) && filtered(call, "user_id", stored.user_id);
    const visible = Object.fromEntries(Object.entries(stored).filter(([key]) => !["payment_key", "user_id", "provider"].includes(key)));
    return { data: match ? visible : null, error: null };
  });
  const w = world({ mocks: { "@/lib/supabase/server": { serverSupabase: () => db }, "@/lib/supabase/session": { getSessionUser: async () => user } } });
  const { GET } = w.load("app/api/payments/payapp/orders/[orderId]/route.ts");
  return { db, get: (id = ORDER_ID) => GET({}, { params: Promise.resolve({ orderId: id }) }) };
}

pin("주문 조회: 본인 200, 비로그인 401, 타인·없는 주문 404 — 거절 응답에 주문 내용이 없다", async () => {
  const mine = lookupWorld(USER);
  const ok = await mine.get();
  assert.equal(ok.status, 200);
  assert.ok(!/SYNTHETIC-PAYMENT-KEY|user_id/.test(JSON.stringify(ok.body)));
  assert.ok(mine.db.calls.every((call) => filtered(call, "user_id", USER.id)), "세션 회원으로 좁히지 않은 조회가 있다");

  const anonymous = lookupWorld(null);
  assert.equal((await anonymous.get()).status, 401);
  assert.equal(anonymous.db.calls.length, 0);

  const stranger = lookupWorld({ ...USER, id: OTHER });
  const denied = await stranger.get();
  assert.equal(denied.status, 404);
  assert.ok(!/39000|basic|paid/.test(JSON.stringify(denied.body)));
  assert.equal(stranger.db.writes().length, 0);

  const malformed = lookupWorld(USER);
  assert.equal((await malformed.get("pa_1' or '1'='1")).status, 404);
  assert.equal(malformed.db.calls.length, 0);
});

function refundWorld(user) {
  const db = fakeDb((call) => {
    if (call.table === "payment_orders") return { data: { order_id: ORDER_ID, amount: 39000, status: "paid", payment_key: "700001" }, error: null };
    if (call.name === "payapp_refund_quote") return { data: { refund: 38220 }, error: null };
  });
  const w = world({ env: PAYAPP_ENV, mocks: { "@/lib/supabase/server": { serverSupabase: () => db }, "@/lib/supabase/session": { getSessionUser: async () => user } } });
  const { POST } = w.load("app/api/admin/payments/[orderId]/refund/route.ts");
  return { db, w, post: (body) => POST({ json: async () => body }, { params: Promise.resolve({ orderId: ORDER_ID }) }) };
}

pin("관리자 환불: 관리자 권한(app_metadata)이 없으면 404이고 주문 조회·외부 취소 호출이 0건이다", async () => {
  const forged = { ...USER, user_metadata: { role: "clicktoon_admin" }, role: "clicktoon_admin" }; // 사용자가 스스로 바꿀 수 있는 값
  for (const user of [null, USER, forged]) {
    const hit = refundWorld(user);
    assert.equal((await hit.post({ memo: "synthetic" })).status, 404);
    assert.deepEqual([hit.db.calls.length, hit.w.sent.length], [0, 0]);
  }
  const admin = { ...USER, app_metadata: { role: "clicktoon_admin" } };
  const over = refundWorld(admin);
  assert.equal((await over.post({ memo: "synthetic", amount: 39001 })).status, 400);
  assert.equal(over.w.sent.length, 0, "결제 금액을 넘는 환불을 외부에 요청했다");
  const quoted = refundWorld(admin);
  assert.equal((await quoted.post({ memo: "synthetic" })).status, 200);
  assert.equal(quoted.w.sent.length, 1); // 대역 fetch — 실제 전송 아님
  assert.equal(new URLSearchParams(quoted.w.sent[0].init.body).get("cancelprice"), "38220");
});

function feedbackWorld(result = { data: "paid", error: null }) {
  const db = fakeDb((call) => (call.op === "rpc" ? result : undefined));
  const w = world({ env: PAYAPP_ENV, mocks: { "@/lib/supabase/server": { serverSupabase: () => db } } });
  const { POST } = w.load("app/api/payments/payapp/feedback/route.ts");
  const form = (fields = {}, signedOk = true) => {
    const responsedate = "20261218120000";
    const hash = createHash("sha256").update(`${PAYAPP_ENV.PAYAPP_USERID}${responsedate}${PAYAPP_ENV.PAYAPP_REQUESTKEY}`).digest("hex");
    return new URLSearchParams({ userid: PAYAPP_ENV.PAYAPP_USERID, linkkey: PAYAPP_ENV.PAYAPP_LINKKEY, linkval: PAYAPP_ENV.PAYAPP_LINKVAL,
      responsedate, hash: signedOk ? hash : "0".repeat(64), var1: ORDER_ID, mul_no: "700001", pay_state: "4", price: "39000", pay_type: "card", ...fields }).toString();
  };
  return { db, w, form, post: (body) => POST({ text: async () => body }) };
}

pin("결제 통지: 검증되지 않은 통지는 403이고 DB·외부 호출이 0건이다", async () => {
  const hit = feedbackWorld();
  for (const body of [hit.form({}, false), hit.form({ userid: "someone-else" }), hit.form({ linkval: "wrong" }), ""]) {
    assert.equal((await hit.post(body)).status, 403);
  }
  assert.deepEqual([hit.db.calls.length, hit.w.sent.length], [0, 0]);
  assert.ok(!JSON.stringify(hit.w.logs).includes(PAYAPP_ENV.PAYAPP_LINKVAL), "로그에 연동 값이 남았다");
});

pin("결제 통지: 검증된 완료 통지는 주문 ID·거래번호·통지 금액으로 완료 RPC를 한 번 호출한다", async () => {
  const hit = feedbackWorld();
  const response = await hit.post(hit.form());
  assert.deepEqual([response.status, response.body], [200, "SUCCESS"]);
  assert.deepEqual(hit.db.calls.map((call) => call.name), ["complete_payapp_order", "record_payapp_notice"]); // 지급 1회와 통지 기록
  const [{ args }] = hit.db.calls;
  assert.deepEqual([args.p_order_id, args.p_mul_no, args.p_price], [ORDER_ID, "700001", 39000]);
  assert.equal(hit.w.sent.length, 0);

  const foreign = feedbackWorld(); // 우리 형식이 아닌 주문 번호: 재시도시키지 않고 아무것도 하지 않는다.
  assert.equal((await foreign.post(foreign.form({ var1: "not-ours" }))).body, "SUCCESS");
  assert.equal((await foreign.post(foreign.form({ var1: "not-ours", pay_state: "1" }))).body, "FAIL"); // 결제 전 확인은 거절한다.
  assert.equal(foreign.db.calls.length, 0);
});

pin("결제 통지: 금액 불일치는 지급 없이 끝내고, 일시 오류는 재시도를 요청하며, 중복 통지는 환불을 부르지 않는다", async () => {
  const mismatch = feedbackWorld({ data: null, error: { message: "PRICE_MISMATCH" } });
  assert.equal((await mismatch.post(mismatch.form({ price: "1" }))).body, "SUCCESS");
  assert.equal(mismatch.db.calls[0].args.p_price, 1);
  const transient = feedbackWorld({ data: null, error: { message: "connection reset" } });
  assert.deepEqual([(await transient.post(transient.form())).status >= 500, transient.w.sent.length], [true, 0]);
  const duplicate = feedbackWorld({ data: "already_paid", error: null });
  assert.equal((await duplicate.post(duplicate.form())).body, "SUCCESS");
  assert.equal(duplicate.w.sent.length, 0);
  const second = feedbackWorld({ data: "needs_refund", error: null });
  await second.post(second.form());
  assert.equal(second.w.sent.length, 1, "이용 중 결제는 전액 취소를 한 번 요청한다(대역 fetch)");
  assert.equal(new URLSearchParams(second.w.sent[0].init.body).get("mul_no"), "700001");
});

// ── C·H · 수집 동의 ──────────────────────────────────────────────────────────
const ANALYTICS_ENV = { NEXT_PUBLIC_ANALYTICS_ENABLED: "true", NEXT_PUBLIC_MIXPANEL_TOKEN: "synthetic-token" };
function analyticsWorld({ env = ANALYTICS_ENV } = {}) {
  // consent: true 허용 / false 거부 / undefined 계정에 선택 기록 없음. mode: ok 정상 / throws 예외 / error 오류 응답.
  const state = { consent: true, mode: "ok", lookups: 0, time: Date.parse("2026-12-18T00:00:00Z") };
  const db = { auth: { admin: { getUserById: async () => {
    state.lookups += 1;
    if (state.mode === "throws") throw new Error("synthetic auth outage");
    if (state.mode === "error") return { data: { user: null }, error: { message: "synthetic auth error" } };
    return { data: { user: { email: USER.email, user_metadata: state.consent === undefined ? {} : { analytics_consent: state.consent } } }, error: null };
  } } } };
  const w = world({ env, now: () => state.time, mocks: { "@/lib/supabase/server": { serverSupabase: () => db } } });
  const { trackServer } = w.load("lib/analytics/server.ts");
  let key = 0;
  const send = (userId = USER.id) => trackServer("generation_succeeded", { generation_id: ROW.id, kind: "pose", provider: "openai", elapsed_ms: 5 }, { userId, eventKey: `event-${++key}` });
  return { state, send, w };
}

pin("서버 수집: 계정에 거부가 기록돼 있거나 동의 조회가 예외로 끝나면 전송 0건이다", async () => {
  const denied = analyticsWorld(); denied.state.consent = false;
  await denied.send(); await denied.send();
  assert.equal(denied.w.sent.length, 0);
  const outage = analyticsWorld(); outage.state.mode = "throws";
  await outage.send();
  assert.equal(outage.w.sent.length, 0);
  const off = analyticsWorld({ env: {} });
  await off.send();
  assert.deepEqual([off.w.sent.length, off.state.lookups], [0, 0], "수집이 꺼져 있는데 회원을 조회했다");
});

pin("서버 수집: 동의한 회원의 전송에도 이메일·IP가 실리지 않는다", async () => {
  const allowed = analyticsWorld();
  await allowed.send();
  assert.equal(allowed.w.sent.length, 1);
  const { url, init } = allowed.w.sent[0];
  assert.match(url, /[?&]ip=0(&|$)/);
  assert.ok(!init.body.includes(USER.email));
  const [{ properties }] = JSON.parse(init.body);
  assert.deepEqual(Object.keys(properties).sort(), ["$insert_id", "$user_id", "distinct_id", "elapsed_ms", "environment", "generation_id",
    "is_authenticated", "is_demo", "is_internal", "kind", "provider", "schema_version", "source", "time", "token"].sort());
});

pin("서버 수집: 철회는 늦어도 5분 뒤부터 반영되고 회원별로 따로 판단한다", async () => {
  const hit = analyticsWorld();
  await hit.send();
  hit.state.consent = false; // 회원이 방금 거부로 바꿨다
  hit.state.time += 5 * 60_000 + 1;
  await hit.send();
  assert.equal(hit.w.sent.length, 1, "5분이 지나도 철회 전 판단을 쓴다");
  hit.state.consent = true;
  await hit.send(OTHER); // 다른 회원의 동의가 앞 회원의 거부를 덮지 않는다
  hit.state.consent = false;
  await hit.send(USER.id);
  assert.deepEqual(hit.w.sent.map((item) => JSON.parse(item.init.body)[0].properties.distinct_id), [USER.id, OTHER]);
});

accept("서버 수집: 철회 직후의 전송도 0건이고, 동의 조회가 오류 응답이면 보내지 않는다", async () => {
  const hit = analyticsWorld();
  await hit.send();
  hit.state.consent = false;
  hit.state.time += 1_000;
  await hit.send();
  assert.equal(hit.w.sent.length, 1, "철회 뒤에도 캐시된 허용으로 전송했다");
  const failed = analyticsWorld(); failed.state.mode = "error"; // Supabase는 실패를 예외가 아니라 error로 돌려준다
  await failed.send();
  assert.equal(failed.w.sent.length, 0, "회원을 확인하지 못했는데 전송했다");
});

baseline("128dad5 서버 수집: 철회 뒤 5분 안에는 계속 전송하고, 조회 오류 응답·선택 기록 없음은 허용으로 본다", async () => {
  const hit = analyticsWorld();
  await hit.send();
  hit.state.consent = false;
  hit.state.time += 4 * 60_000;
  await hit.send();
  assert.equal(hit.w.sent.length, 2);
  const failed = analyticsWorld(); failed.state.mode = "error";
  await failed.send();
  assert.equal(failed.w.sent.length, 1);
  const unset = analyticsWorld(); unset.state.consent = undefined;
  await unset.send();
  assert.equal(unset.w.sent.length, 1);
});

pin("브라우저 수집: 명시적 선택이 우선하고, 선택이 없으면 국내(KR)로 확인된 방문자만 허용한다", () => {
  const check = (stored, blocked = false) => {
    const w = world();
    w.context.window = { localStorage: { getItem: (key) => { if (blocked) throw new Error("blocked"); return stored[key] ?? null; }, setItem() {} },
      dispatchEvent() {} };
    w.context.Event = class {};
    return w.load("lib/analytics/consent.ts").analyticsConsented();
  };
  const CONSENT = "clicktoon:cookie-consent"; const GEO = "clicktoon:geo";
  assert.equal(check({ [CONSENT]: "denied", [GEO]: "KR" }), false, "국내 방문자의 거부를 무시했다");
  assert.equal(check({ [CONSENT]: "granted", [GEO]: "DE" }), true);
  assert.equal(check({ [GEO]: "KR" }), true);
  assert.equal(check({ [GEO]: "DE" }), false);
  assert.equal(check({}), false, "국가를 모르는데 수집을 허용했다");
  assert.equal(check({ [CONSENT]: "yes", [GEO]: "DE" }), false, "알 수 없는 값은 동의가 아니다");
  assert.equal(check({ [CONSENT]: "granted" }, true), false, "저장소를 읽지 못하면 허용하지 않는다");
});

// ── AUTH-01 · 모든 API 경로의 분류와 가드 ────────────────────────────────────
// session: 세션 회원 필수 / optional: 공개지만 세션이 있으면 개인화 / public: 누구나, 쓰기 없음
// admin: app_metadata 관리자 / qstash·payapp: 서명 / secret: 관리자 비밀값 / dev: 개발 환경 전용
const ROUTES = {
  "account/delete": ["session", "POST"],
  "admin/demo": ["secret", "GET"],
  "admin/payments/[orderId]/refund": ["admin", "POST"],
  "admin/policy": ["admin", "POST"],
  "admin/images": ["admin", "GET"],
  "admin/images/[id]": ["admin", "GET"],
  "characters/[id]/adopt-concept": ["session", "POST"],
  "characters/[id]/views": ["session", "POST"],
  "characters/[id]/sharing": ["session", "PUT"],
  "characters/[id]/save": ["session", "POST,DELETE"],
  "characters/[id]": ["session", "GET,PATCH,DELETE"],
  "characters/from-concept": ["session", "POST"],
  "characters": ["session", "GET,POST"],
  "collections": ["session", "GET,POST"],
  "compositions/counts": ["public", "GET"],
  "compositions/popular": ["public", "GET"],
  "compositions/use": ["optional", "POST"],
  "creators/[id]": ["public", "GET"],
  "dev/ultimate-rig": ["dev", "GET"],
  "drawing-styles/[id]": ["session", "PATCH,DELETE"],
  "drawing-styles": ["session", "GET,POST"],
  "feed/[id]": ["optional", "GET"],
  "feed": ["optional", "GET"],
  "generate": ["session", "POST"],
  "generations/[id]/feedback": ["session", "GET,PUT,POST"],
  "generations/[id]/like": ["session", "POST,DELETE"],
  "generations/[id]/retry": ["session", "POST"],
  "generations/[id]": ["session", "GET,DELETE"],
  "generations/[id]/scene": ["optional", "GET"],
  "generations/[id]/thumb": ["session", "PUT"],
  "generations/[id]/title": ["session", "PATCH"],
  "generations/[id]/visibility": ["session", "PATCH"],
  "generations": ["session", "GET"],
  "geo": ["public", "GET"],
  "hourly-usage": ["session", "GET"],
  "jobs/index": ["qstash", "POST"],
  "jobs/pose-example": ["qstash", "POST"],
  "jobs/failed": ["qstash", "POST"], // J 예정(실패 콜백). 생기면 QStash 서명 가드를 요구한다
  "jobs/publish": ["qstash", "POST"], // J 예정(발행 전용 경로)
  "jobs/reap": ["qstash", "POST"],
  "jobs/run": ["qstash", "POST"],
  "payments/history": ["session", "GET"],
  "payments/payapp/feedback": ["payapp", "POST"],
  "payments/payapp/orders/[orderId]": ["session", "GET"],
  "payments/payapp/orders": ["session", "POST"],
  "payments/payapp/return": ["public", "GET,POST"],
  "payments/payapp/status": ["public", "GET"], // 요금제 버튼: 비로그인은 결제 공개 여부만, 로그인은 본인 이용권만
  "payments/plans": ["public", "GET"], // F가 추가하는 공개 판매 목록(128dad5에는 없음)
  "policy": ["public", "GET"], // 비회원에게 보이는 무료 생성 횟수·회복 시간
  "private-images/[id]": ["session", "GET"],
  "profile/avatar": ["session", "PUT,DELETE"],
  "profile": ["session", "GET,PATCH"],
  "public-images/[kind]/[id]": ["public", "GET"],
  "quota": ["session", "GET"],
  "reference-pose/[id]/feedback": ["session", "PUT"],
  "reference-pose": ["session", "POST"],
  "saved-poses/[id]/like": ["session", "POST,DELETE"],
  "saved-poses/[id]/public": ["public", "GET"],
  "saved-poses/[id]": ["session", "DELETE"],
  "saved-poses/import": ["session", "POST"],
  "saved-poses": ["session", "GET,POST"],
  "survey": ["session", "POST,PUT,DELETE"],
  "usage/history": ["session", "GET"],
  "wallet/ledger": ["session", "GET"],
  "wallet": ["session", "GET"],
};
function discoverRoutes(dir = path.join(REPO, "app", "api"), found = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) discoverRoutes(full, found);
    else if (entry.name === "route.ts") {
      const source = fs.readFileSync(full, "utf8");
      const methods = [...source.matchAll(/export\s+(?:async\s+function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].map((match) => match[1]);
      found[path.relative(path.join(REPO, "app", "api"), dir).split(path.sep).join("/")] = { source, methods };
    }
  }
  return found;
}
const GUARD = {
  session: /getSessionUser\(/, optional: /getSessionUser\(/, admin: /isAdmin\(/, qstash: /verifyQstashRequest\(/,
  payapp: /verifyFeedback\(/, secret: /ADMIN_DEMO_SECRET/, dev: /NODE_ENV/,
};

pin("API 경로·메서드가 모두 분류돼 있다 (미분류 0건)", () => {
  const found = discoverRoutes();
  const actual = Object.fromEntries(Object.entries(found).map(([route, info]) => [route, info.methods.join(",")]));
  const expected = Object.fromEntries(Object.entries(ROUTES).map(([route, [, methods]]) => [route, methods]));
  // 새 경로·메서드는 이 표에 분류와 함께 추가한다. 스프린트에서 늘어난 경로는 문서의 "분류 갱신"을 따른다.
  const unclassified = Object.keys(actual).filter((route) => !(route in expected));
  const changed = Object.keys(expected).filter((route) => route in actual && actual[route] !== expected[route]);
  assert.deepEqual({ unclassified, changed }, { unclassified: [], changed: [] });
});

pin("분류별 가드가 소스에 있다: 세션 401·본인 ID 사용, 서명·관리자 확인, 공개 경로의 쓰기 금지", () => {
  const found = discoverRoutes();
  const problems = [];
  for (const [route, [category]] of Object.entries(ROUTES)) {
    const info = found[route];
    if (!info) continue; // 사라진 경로는 위 테스트가 아니라 정리 작업의 몫
    const { source } = info;
    if (GUARD[category] && !GUARD[category].test(source)) problems.push(`${route}: ${category} 가드 없음`);
    if (category === "session") {
      if (!/status:\s*401/.test(source)) problems.push(`${route}: 비로그인 401 없음`);
      if (!/user\.id/.test(source)) problems.push(`${route}: 세션 회원 ID를 쓰지 않음`);
      // 회원 ID·가격·잔액을 요청 본문에서 꺼내 쓰지 않는다(정적 근사).
      if (/(parsed\.data|body|payload)\.(owner|userId|user_id|price|credits|balance)\b/.test(source)) problems.push(`${route}: 본문의 회원 ID·금액 사용`);
    }
    if (category === "public" && /serverSupabase\(\)[\s\S]{0,400}\.(insert|update|delete|upsert)\(/.test(source)) problems.push(`${route}: 공개 경로의 DB 쓰기`);
    if (["qstash", "payapp"].includes(category) && /getSessionUser\(/.test(source)) problems.push(`${route}: 서명 경로가 세션에 의존`);
  }
  assert.deepEqual(problems, []);
});
