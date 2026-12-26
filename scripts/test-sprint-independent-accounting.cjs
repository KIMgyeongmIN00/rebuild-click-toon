/* eslint-disable @typescript-eslint/no-require-imports */
// 스프린트 B·E·F 독립 수용 테스트 — 차감 반환 원자성과 주문 조건 고정.
//
// 구현 담당과 따로 작성한 합성 시나리오다. 메모리 안의 PGlite에 supabase/bootstrap 0001~0010과
// 0022 이후 번호의 스프린트 마이그레이션(있을 때)을 그대로 적용한다. DB 주소를 받지 않으며
// 네트워크·운영 DB·실결제를 쓰지 않는다. 배경과 판정 기준: docs/rebuild/common/sprint-independent.md
//
//   SPRINT_PGLITE_DIR  @electric-sql/pglite가 설치된 폴더(…/node_modules의 부모). 없으면 전부 건너뜀.
//   SPRINT_MODE        (없음)   현행·목표 모두에서 성립해야 하는 고정 계약만 실행
//                      baseline 128dad5의 알려진 결함 관측값까지 단언(수정 후에는 실패해야 정상)
//                      accept   목표 계약까지 단언(B·F 반영 전에는 실패해야 정상)
//   SPRINT_FAIL_RPC    종료 RPC 이름. 기본 fail_generation_atomic(uuid, text, boolean[, uuid]).
//
// 한계: PGlite는 연결이 하나라 서로 다른 세션의 동시 실행을 재현하지 못한다. 여기의 경합
// 사례는 "직렬 교차 순서"이며 다중 세션 경합의 통과 근거가 아니다.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const applyFeedSchema = require("./isolated-feed-schema.cjs");

const MODE = process.env.SPRINT_MODE || "";
const PGLITE_DIR = process.env.SPRINT_PGLITE_DIR || "";
const FAIL_RPC = process.env.SPRINT_FAIL_RPC || "fail_generation_atomic";
if (!/^[a-z_][a-z0-9_]*$/.test(FAIL_RPC)) throw new Error("SPRINT_FAIL_RPC must be a plain function name");
const ROOT = path.join(__dirname, "..", "supabase", "bootstrap");
const pglitePath = PGLITE_DIR && path.join(PGLITE_DIR, "node_modules", "@electric-sql", "pglite", "dist");
const available = !!pglitePath && fs.existsSync(path.join(pglitePath, "index.cjs"));
const skipAll = available ? false : "PGlite 없음 — SPRINT_PGLITE_DIR을 지정하면 실행(통과로 세지 않는다)";

/** 현행과 목표 양쪽에서 지켜야 하는 계약. */
const pin = (name, fn) => test(`[고정] ${name}`, { skip: skipAll }, fn);
/** 목표 계약. 구현 반영 전에는 실패가 정상이라 accept 모드에서만 실행한다. */
const accept = (name, fn) => test(`[목표] ${name}`, { skip: skipAll || (MODE === "accept" ? false : "SPRINT_MODE=accept에서 실행") }, fn);
/** 기준선 결함 관측값. 수정이 들어오면 실패해야 하므로 baseline 모드에서만 실행한다. */
const baseline = (name, fn) => test(`[기준선] ${name}`, { skip: skipAll || (MODE === "baseline" ? false : "SPRINT_MODE=baseline에서 실행") }, fn);

let db;
let sprintFiles = [];
let hasFailRpc = false;
let serial = 0;

const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const scalar = async (sql, params = []) => Object.values(await one(sql, params) ?? { v: null })[0];
const uuid = (prefix) => `${prefix}000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`;
const orderId = () => `pa_${String(++serial).padStart(32, "0")}`;

before(async () => {
  if (!available) return;
  const { PGlite } = require(path.join(pglitePath, "index.cjs"));
  const { pgcrypto } = require(path.join(pglitePath, "contrib", "pgcrypto.cjs"));
  db = new PGlite({ extensions: { pgcrypto } });
  // Supabase의 Auth·Storage는 최소 스키마로 대신한다(기준선 문서와 같은 방식).
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create schema storage; create table storage.buckets(id text primary key, name text, public boolean);
    -- 0026·0027이 읽는 열만 둔다. 실제 테이블은 0012에 있다(sprint-verify-db.cjs와 같은 방식).
    create table public.creator_profiles(user_id uuid primary key references auth.users(id) on delete cascade,
      public_id text, nickname text, avatar_path text, created_at timestamptz default now());`);
  const all = fs.readdirSync(ROOT).filter((file) => /^\d{4}_.+\.sql$/.test(file) && !file.includes("verify")).sort();
  // 0011~0021은 migrations/ 체인·pgvector가, 0030은 0019가 필요해 격리 DB에 올리지 않는다(문서의 한계 참고).
  const base = all.filter((file) => file < "0011");
  sprintFiles = all.filter((file) => file >= "0022" && !file.startsWith("0030"));
  for (const file of [...base, ...sprintFiles]) {
    try {
      await db.exec(fs.readFileSync(path.join(ROOT, file), "utf8"));
      if (file.startsWith("0001")) await applyFeedSchema(db);
    }
    catch (error) { throw new Error(`${file} 적용 실패: ${error.message}`); }
  }
  hasFailRpc = !!(await scalar("select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1", [FAIL_RPC]));
});
after(async () => { if (db) await db.close(); });

// ── 합성 픽스처 ──────────────────────────────────────────────────────────────
async function member() {
  const id = uuid("a1"); const character = uuid("a2");
  await db.query("insert into auth.users(id) values ($1::uuid)", [id]);
  await db.query("insert into public.characters(id, owner, name, ref_path) values ($1::uuid, $2::uuid, 'synthetic', 'synthetic')", [character, id]);
  return { id, character };
}
async function catalog(plan = "basic") {
  return one("select price_krw as price, monthly_credits as credits from public.plans where id = $1", [plan]);
}
/** 주문 API가 하는 일과 같은 값으로 대기 주문을 만든다(가격·지급량은 그 시점 카탈로그). */
async function order(user, plan = "basic") {
  const id = orderId(); const { price, credits } = await catalog(plan);
  await db.query("insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status, provider) values ($1, $2::uuid, $3, $4, $5, 'pending', 'payapp')",
    [id, user.id, plan, price, credits]);
  return { id, price, credits, mulNo: String(700000 + serial) };
}
const notifyPaid = (o, price = o.price, mulNo = o.mulNo) =>
  scalar("select public.complete_payapp_order($1, $2, $3, 'card')", [o.id, mulNo, price]);
const notifyCanceled = (o, mulNo = o.mulNo) =>
  scalar("select public.cancel_payapp_order($1, $2, 'synthetic cancel')", [o.id, mulNo]);
async function pass(user, plan = "basic") { const o = await order(user, plan); assert.equal(await notifyPaid(o), "paid"); return o; }
const enqueue = (user, kind = "pose", unlimited = false) =>
  scalar("select public.enqueue_metered_generation($1::uuid, 'openai', '{}'::jsonb, null, null, $2, $3::uuid, $4, array[$1::uuid], null, $5)",
    [user.character, `key-${++serial}`, user.id, kind, unlimited]);

/**
 * 실패 확정. 종료 RPC가 있으면 그것만 호출한다. 없으면 128dad5의 앱 경로(상태 변경 → 별도 반환
 * 호출)를 같은 순서로 재현한다. RPC 유무 자체는 [목표] 사례가 따로 단언한다.
 * 돌려주는 값은 실패로 전이된 행 수.
 */
async function failGeneration(id, { reap = false } = {}) {
  if (hasFailRpc) return scalar(`select count(*)::int from public.${FAIL_RPC}($1::uuid, $2, $3)`, [id, "synthetic failure", reap]);
  const cutoff = reap ? "and result_path is null and ((status = 'queued' and updated_at < now() - interval '20 minutes') or updated_at < now() - interval '150 minutes')" : "";
  const moved = await scalar(`with changed as (update public.generations set status = 'failed', error_message = 'synthetic failure', updated_at = now()
    where id = $1::uuid and status in ('queued','processing') ${cutoff} returning id) select count(*)::int from changed`, [id]);
  if (moved) await db.query("select public.credit_refund($1::uuid)", [id]);
  return moved;
}
const complete = (id) => scalar(`with changed as (update public.generations set status = 'done', result_path = 'synthetic/result.webp', updated_at = now()
  where id = $1::uuid and status in ('queued','processing') returning id) select count(*)::int from changed`, [id]);
const age = (id, minutes) => db.query("update public.generations set updated_at = now() - make_interval(mins => $2::int) where id = $1::uuid", [id, minutes]);

async function books(user, generation) {
  const wallet = await one("select balance from public.wallets where user_id = $1::uuid", [user.id]);
  const status = await scalar("select public.credit_status($1::uuid)", [user.id]);
  const paidSum = await scalar("select coalesce(sum(delta), 0)::int from public.credit_ledger where user_id = $1::uuid and bucket = 'paid'", [user.id]);
  const out = { balance: wallet?.balance ?? 0, paidSum, shownPaid: status.paid, shownFree: status.free, status };
  if (generation) {
    out.state = await scalar("select status from public.generations where id = $1::uuid", [generation]);
    out.debits = (await db.query("select delta, bucket from public.credit_ledger where reason = 'generation' and ref = $1", [generation])).rows;
    out.refunds = (await db.query("select delta, bucket from public.credit_ledger where reason = 'refund' and ref = $1", [generation])).rows;
    out.ledgerRows = await scalar("select count(*)::int from public.credit_ledger where ref like '%' || $1 || '%'", [generation]);
  }
  // 불변식: 유료 지갑 잔액은 그 회원의 유료 원장 합과 항상 같다.
  assert.equal(out.balance, out.paidSum, "지갑 유료 잔액과 유료 원장 합이 다르다");
  return out;
}
async function rejects(promise, pattern) {
  let error = null;
  try { await promise; } catch (caught) { error = caught; }
  assert.ok(error, `오류가 나야 한다: ${pattern}`);
  assert.match(String(error.message), pattern);
}

// ── B · 생성 실패와 차감 반환 ────────────────────────────────────────────────
pin("유료 포즈 실패: 실패 기록과 20크레딧 반환이 한 번만 반영된다", async () => {
  const { user } = await paidMember();
  const generation = await enqueue(user);
  let seen = await books(user, generation);
  assert.deepEqual([seen.balance, seen.state, seen.debits], [980, "queued", [{ delta: -20, bucket: "paid" }]]);
  assert.equal(await failGeneration(generation), 1);
  seen = await books(user, generation);
  assert.deepEqual([seen.balance, seen.state, seen.refunds], [1000, "failed", [{ delta: 20, bucket: "paid" }]]);
  // 같은 통지가 다시 와도, 반환 함수를 직접 다시 불러도 추가 반영은 없다.
  assert.equal(await failGeneration(generation), 0);
  await db.query("select public.credit_refund($1::uuid)", [generation]);
  seen = await books(user, generation);
  assert.deepEqual([seen.balance, seen.refunds.length, seen.shownPaid], [1000, 1, 1000]);
});

/** 이용권이 있는 회원. 유료 플랜에는 무료 횟수가 없어 다음 접수는 유료 버킷에서 차감된다. */
async function paidMember() {
  const user = await member(); const bought = await pass(user);
  return { user, bought };
}

pin("유료 컨셉 실패: 차감한 10크레딧만 돌려준다", async () => {
  const { user } = await paidMember();
  const generation = await enqueue(user, "concept");
  assert.equal((await books(user, generation)).balance, 990);
  assert.equal(await failGeneration(generation), 1);
  const seen = await books(user, generation);
  assert.deepEqual([seen.balance, seen.refunds], [1000, [{ delta: 10, bucket: "paid" }]]);
});

pin("무료 생성 실패: 무료 1회만 돌아오고 유료 잔액은 생기지 않는다", async () => {
  const user = await member();
  const generation = await enqueue(user);
  let seen = await books(user, generation);
  assert.deepEqual([seen.shownFree, seen.balance, seen.debits], [9, 0, [{ delta: -1, bucket: "free" }]]);
  assert.equal(await failGeneration(generation), 1);
  seen = await books(user, generation);
  assert.deepEqual([seen.shownFree, seen.balance, seen.refunds, seen.state], [10, 0, [{ delta: 1, bucket: "free" }], "failed"]);
});

pin("무차감(시연) 실패: 원장 행이 하나도 생기지 않는다", async () => {
  const { user } = await paidMember();
  const generation = await enqueue(user, "pose", true);
  assert.equal(await failGeneration(generation), 1);
  const seen = await books(user, generation);
  assert.deepEqual([seen.state, seen.ledgerRows, seen.balance], ["failed", 0, 1000]);
});

pin("완료 건에는 실패·반환이 적용되지 않는다 (직렬: 완료 → 실패 통지 → 회수)", async () => {
  const { user } = await paidMember();
  const generation = await enqueue(user);
  assert.equal(await complete(generation), 1);
  assert.equal(await failGeneration(generation), 0);
  await age(generation, 200);
  assert.equal(await failGeneration(generation, { reap: true }), 0);
  const seen = await books(user, generation);
  assert.deepEqual([seen.state, seen.refunds, seen.balance], ["done", [], 980]);
});

pin("실패가 먼저면 늦은 완료가 덮어쓰지 못한다 (직렬: 실패 → 완료 저장)", async () => {
  const { user } = await paidMember();
  const generation = await enqueue(user);
  assert.equal(await failGeneration(generation), 1);
  assert.equal(await complete(generation), 0);
  const seen = await books(user, generation);
  assert.deepEqual([seen.state, seen.refunds.length, seen.balance], ["failed", 1, 1000]);
});

pin("회수 기한: 대기 20분·실행 150분 전에는 회수하지 않고, 결과가 있으면 회수하지 않는다", async () => {
  const { user } = await paidMember();
  const queued = await enqueue(user);
  assert.equal(await failGeneration(queued, { reap: true }), 0, "방금 접수한 작업을 회수했다");
  await age(queued, 19);
  assert.equal(await failGeneration(queued, { reap: true }), 0, "19분 대기 작업을 회수했다");
  assert.deepEqual([(await books(user, queued)).state, (await books(user, queued)).balance], ["queued", 980]);
  await age(queued, 21);
  assert.equal(await failGeneration(queued, { reap: true }), 1);
  assert.equal((await books(user, queued)).balance, 1000);

  const running = await enqueue(user);
  await db.query("update public.generations set status = 'processing' where id = $1::uuid", [running]);
  await age(running, 149);
  assert.equal(await failGeneration(running, { reap: true }), 0, "149분 실행 작업을 회수했다");
  await db.query("update public.generations set result_path = 'synthetic/late.webp' where id = $1::uuid", [running]);
  await age(running, 151);
  assert.equal(await failGeneration(running, { reap: true }), 0, "결과 경로가 있는 작업을 회수했다");
  await db.query("update public.generations set result_path = null where id = $1::uuid", [running]);
  await age(running, 151);
  assert.equal(await failGeneration(running, { reap: true }), 1);
  const seen = await books(user, running);
  assert.deepEqual([seen.state, seen.refunds.length, seen.balance], ["failed", 1, 1000]);
});

pin("이용권이 끝난 뒤 실패한 유료 생성은 쓸 수 있는 유료 잔액을 만들지 않는다", async () => {
  const { user } = await paidMember();
  const generation = await enqueue(user);
  await db.query("update public.user_plans set current_period_end = now() - interval '1 minute' where user_id = $1::uuid", [user.id]);
  assert.equal(await failGeneration(generation), 1);
  let seen = await books(user, generation);
  assert.deepEqual([seen.state, seen.shownPaid], ["failed", 0]);
  // 다음 이용권을 사면 잔액은 새 주문량과 같다(끝난 이용권의 잔액이 합쳐지지 않는다).
  const next = await pass(user);
  seen = await books(user);
  assert.deepEqual([seen.balance, seen.shownPaid], [next.credits, next.credits]);
});

pin("돈과 종료 함수는 브라우저 역할이 실행·수정할 수 없다", async () => {
  const functions = (await db.query(`select p.oid::regprocedure::text as signature from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any($1::text[])`, [[
    "credit_refund", "enqueue_metered_generation", "complete_payapp_order", "cancel_payapp_order", "activate_paid_plan",
    "charge_generation_credit", "expire_paid_credits", "payapp_refund_quote", "credit_status", "grant_admin_plan", FAIL_RPC,
    "create_payapp_order", "generation_reap_candidates", "generation_refund_audit",
  ]])).rows.map((row) => row.signature);
  assert.ok(functions.length >= 10);
  for (const signature of functions) for (const role of ["anon", "authenticated"]) {
    assert.equal(await scalar("select has_function_privilege($1, $2, 'execute')", [role, signature]), false, `${role}가 ${signature} 실행 가능`);
  }
  for (const table of ["wallets", "credit_ledger", "payment_orders", "user_plans", "plans", "generations", "job_outbox"]) {
    for (const role of ["anon", "authenticated"]) for (const privilege of ["insert", "update", "delete"]) {
      assert.equal(await scalar("select has_table_privilege($1, $2, $3)", [role, `public.${table}`, privilege]), false, `${role}가 ${table} ${privilege} 가능`);
    }
  }
});

accept("종료 RPC가 있고 서버 역할만 실행한다", async () => {
  assert.ok(hasFailRpc, `public.${FAIL_RPC} 없음`);
  const signature = await scalar("select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1", [FAIL_RPC]);
  assert.equal(await scalar("select has_function_privilege('service_role', $1, 'execute')", [signature]), true);
  // 구조 검사(동시성 실측이 아님): 대상 행을 잠그고 판단한다.
  assert.match(await scalar("select pg_get_functiondef($1::regprocedure)", [signature]), /for update/i);
});

accept("반환 기록 중 오류가 나면 실패 상태도 함께 되돌아가고, 재처리로 정확히 한 번 반환된다", async () => {
  assert.ok(hasFailRpc, `public.${FAIL_RPC} 없음 — 실패와 반환이 아직 한 호출이 아니다`);
  const { user } = await paidMember();
  const generation = await enqueue(user);
  await db.exec(`create function public.sprint_independent_fault() returns trigger language plpgsql as $$
    begin if new.reason = 'refund' then raise exception 'SYNTHETIC_INTERRUPTION'; end if; return new; end $$;
    create trigger sprint_independent_fault before insert on public.credit_ledger for each row execute function public.sprint_independent_fault();`);
  try {
    await rejects(failGeneration(generation), /SYNTHETIC_INTERRUPTION/);
  } finally {
    await db.exec("drop trigger sprint_independent_fault on public.credit_ledger; drop function public.sprint_independent_fault();");
  }
  let seen = await books(user, generation);
  assert.deepEqual([seen.state, seen.balance, seen.refunds], ["queued", 980, []], "오류 뒤에 실패 상태만 남았다");
  assert.equal(await failGeneration(generation), 1);
  assert.equal(await failGeneration(generation), 0);
  seen = await books(user, generation);
  assert.deepEqual([seen.state, seen.balance, seen.refunds], ["failed", 1000, [{ delta: 20, bucket: "paid" }]]);
});

accept("취소된 이용권에서 차감한 생성이 실패해도 새 이용권 잔액에 더해지지 않는다", async () => {
  const { user, bought } = await paidMember();
  const generation = await enqueue(user);
  assert.equal(await notifyCanceled(bought), "paid_canceled");
  assert.equal((await books(user)).balance, 0);
  const next = await pass(user);
  assert.equal(await failGeneration(generation), 1);
  const seen = await books(user, generation);
  assert.deepEqual([seen.state, seen.balance, seen.shownPaid], ["failed", next.credits, next.credits]);
});

baseline("128dad5: 실패만 커밋되면 회수 조건이 그 행을 다시 찾지 못해 20크레딧이 남지 않는다", async () => {
  const { user } = await paidMember();
  const generation = await enqueue(user);
  await db.query("update public.generations set status = 'failed' where id = $1::uuid and status in ('queued','processing')", [generation]);
  await age(generation, 500);
  const found = await scalar("select count(*)::int from public.generations where id = $1::uuid and status in ('queued','processing') and result_path is null", [generation]);
  const seen = await books(user, generation);
  assert.deepEqual([found, seen.balance, seen.refunds], [0, 980, []]);
});

baseline("128dad5: 취소 뒤 재구매한 회원의 옛 생성이 실패하면 새 잔액이 20 늘어난다", async () => {
  assert.equal(hasFailRpc, false, "종료 RPC가 생겼다 — 이 관측은 기준선 전용");
  const { user, bought } = await paidMember();
  const generation = await enqueue(user);
  await notifyCanceled(bought);
  const next = await pass(user);
  await failGeneration(generation);
  assert.equal((await books(user, generation)).balance, next.credits + 20);
});

// ── E·F · 주문 조건 고정과 결제 통지 ─────────────────────────────────────────
async function withCatalog(change, run) {
  const before = await catalog();
  await db.query(`update public.plans set ${change} where id = 'basic'`);
  try { return await run(); }
  finally { await db.query("update public.plans set price_krw = $1, monthly_credits = $2 where id = 'basic'", [before.price, before.credits]); }
}
const granted = (o) => scalar("select coalesce(sum(delta), 0)::int from public.credit_ledger where reason = 'topup' and ref = 'plan:' || $1", [o.id]);
const orderRow = (o) => one("select status, amount, credits, payment_key from public.payment_orders where order_id = $1", [o.id]);

pin("정상 통지: 주문량 = 원장 지급량 = 지갑 = 환불 기준량, 반복 통지는 추가 지급 0", async () => {
  const user = await member(); const o = await order(user);
  assert.equal(await notifyPaid(o), "paid");
  assert.equal(await notifyPaid(o), "already_paid");
  assert.equal(await notifyPaid(o), "already_paid");
  const seen = await books(user);
  const quote = await scalar("select public.payapp_refund_quote($1)", [o.id]);
  assert.deepEqual([o.credits, await granted(o), seen.balance, quote.credits, quote.remaining, seen.status.plan.monthlyCredits], Array(6).fill(1000));
  assert.deepEqual([quote.refund, quote.withinWithdrawal], [o.price, true]);
  assert.equal(await scalar("select count(*)::int from public.credit_ledger where user_id = $1::uuid and reason = 'topup'", [user.id]), 1);
  assert.equal(await scalar("select payment_order_id from public.user_plans where user_id = $1::uuid", [user.id]), o.id);
});

pin("검증 실패한 통지는 지급하지 않는다: 금액 불일치·다른 거래번호·없는 주문", async () => {
  const user = await member(); const o = await order(user);
  await rejects(notifyPaid(o, o.price - 1), /PRICE_MISMATCH/);
  await rejects(scalar("select public.complete_payapp_order('pa_ffffffffffffffffffffffffffffffff', '1', 39000, 'card')"), /ORDER_NOT_FOUND/);
  assert.deepEqual([(await orderRow(o)).status, await granted(o), (await books(user)).balance], ["pending", 0, 0]);
  assert.equal(await notifyPaid(o), "paid");
  await rejects(notifyPaid(o, o.price, "999999"), /ORDER_ALREADY_PAID_OTHER/);
  assert.deepEqual([await granted(o), (await books(user)).balance], [1000, 1000]);
});

pin("부분 사용 뒤 환불 기준: 가격 × 남은 수량 ÷ 주문량", async () => {
  const { user, bought } = await paidMember();
  const generation = await enqueue(user);
  await complete(generation);
  const quote = await scalar("select public.payapp_refund_quote($1)", [bought.id]);
  assert.deepEqual([quote.credits, quote.remaining, quote.used, quote.refund], [1000, 980, 20, Math.floor(bought.price * 980 / 1000)]);
});

pin("취소 통지: 이용권과 남은 잔액을 한 번만 회수하고, 순서가 뒤집혀도 지급하지 않는다", async () => {
  const user = await member(); const paid = await pass(user);
  assert.equal(await notifyCanceled(paid), "paid_canceled");
  assert.equal(await notifyCanceled(paid), "already_canceled");
  let seen = await books(user);
  assert.deepEqual([seen.balance, seen.status.plan.id, (await orderRow(paid)).status], [0, "free", "canceled"]);
  assert.equal(await scalar("select count(*)::int from public.credit_ledger where user_id = $1::uuid and reason = 'revoke'", [user.id]), 1);
  // 취소된 주문에 결제 완료 통지가 다시 와도 되살아나지 않는다.
  await rejects(notifyPaid(paid), /ORDER_NOT_PENDING/);

  // 역순: 결제 전에 취소가 먼저 도착한 주문.
  const other = await member(); const early = await order(other);
  assert.equal(await notifyCanceled(early), "canceled");
  await rejects(notifyPaid(early), /ORDER_NOT_PENDING/);
  seen = await books(other);
  assert.deepEqual([seen.balance, await granted(early), seen.status.plan.id], [0, 0, "free"]);
});

pin("이용 중에 결제된 두 번째 주문은 지급 없이 환불 대상으로 남는다", async () => {
  const user = await member(); const second = await order(user); const first = await pass(user);
  assert.equal(await notifyPaid(second), "needs_refund");
  // 반복 통지의 반환값은 구현이 정한다(현행 needs_refund). 지급으로 바뀌지만 않으면 된다.
  assert.match(await notifyPaid(second), /^(needs_refund|refund_pending)$/);
  const seen = await books(user);
  assert.deepEqual([seen.balance, await granted(second), (await orderRow(second)).status], [first.credits, 0, "failed"]);
  assert.equal(await scalar("select payment_order_id from public.user_plans where user_id = $1::uuid", [user.id]), first.id);
});

pin("지난 주문의 취소는 현재 이용권과 잔액을 바꾸지 않는다", async () => {
  const user = await member(); const old = await pass(user);
  await db.query("update public.user_plans set current_period_end = now() - interval '1 minute' where user_id = $1::uuid", [user.id]);
  const current = await pass(user);
  assert.equal(await notifyCanceled(old), "paid_canceled");
  const seen = await books(user);
  assert.deepEqual([seen.balance, seen.shownPaid, seen.status.plan.id], [current.credits, current.credits, "basic"]);
  assert.equal(await scalar("select payment_order_id from public.user_plans where user_id = $1::uuid", [user.id]), current.id);
});

for (const [label, change] of [["늘린", "monthly_credits = 1100"], ["줄인", "monthly_credits = 900"]]) {
  accept(`주문 뒤 월 지급량을 ${label} 경우에도 주문한 수량만 지급한다 (차이 0)`, async () => {
    const user = await member(); const o = await order(user);
    await withCatalog(change, async () => {
      assert.equal(await notifyPaid(o), "paid");
      const seen = await books(user);
      const quote = await scalar("select public.payapp_refund_quote($1)", [o.id]);
      assert.deepEqual([await granted(o), seen.balance, quote.credits, quote.remaining, seen.status.plan.monthlyCredits], Array(5).fill(o.credits));
      assert.equal(quote.refund, o.price);
    });
  });
}

accept("주문 뒤 가격이 바뀌어도 주문 금액으로 결제된 통지는 주문 조건대로 완료된다", async () => {
  const user = await member(); const o = await order(user);
  await withCatalog("price_krw = 45000, monthly_credits = 1200", async () => {
    await rejects(notifyPaid(o, 45000), /PRICE_MISMATCH/); // 새 가격으로 온 통지는 이 주문의 결제가 아니다.
    assert.equal(await notifyPaid(o), "paid");
    assert.equal(await notifyPaid(o), "already_paid");
    const seen = await books(user);
    assert.deepEqual([await granted(o), seen.balance, (await orderRow(o)).amount], [o.credits, o.credits, o.price]);
  });
});

baseline("128dad5: 주문 뒤 월 지급량만 1,100으로 바꾸면 지갑이 주문량보다 100 많다", async () => {
  const user = await member(); const o = await order(user);
  await withCatalog("monthly_credits = 1100", async () => {
    await notifyPaid(o);
    assert.equal((await books(user)).balance - o.credits, 100);
  });
});

baseline("128dad5: 주문 뒤 가격이 바뀌면 결제 통지가 계속 오류로 끝나 주문이 대기 상태로 남는다", async () => {
  const user = await member(); const o = await order(user);
  await withCatalog("price_krw = 45000", async () => {
    await rejects(notifyPaid(o), /PLAN_PAYMENT_MISMATCH/);
    assert.deepEqual([(await orderRow(o)).status, await granted(o)], ["pending", 0]);
  });
});
