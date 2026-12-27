/* eslint-disable @typescript-eslint/no-require-imports */
// What the admin generation screen says about a job, from its recorded state.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, file);
const d = require("../lib/generation/diagnosis.ts");

const now = Date.parse("2026-12-27T12:00:00Z");
const ago = (minutes) => new Date(now - minutes * 60_000).toISOString();
const outbox = (extra = {}) => ({ mode: "standard", status: "pending", attempts: 1, publish_round: 0, last_error: null, ...extra });

test("every fixed failure message in the code has its own reason", () => {
  const fixed = ["lib/jobs/dispatch.ts", "lib/jobs/leased-run.ts"].flatMap((file) =>
    [...fs.readFileSync(file, "utf8").matchAll(/_MESSAGE = "([^"]+)"/g)].map(([, message]) => message));
  assert.equal(fixed.length, 3);
  const sql = fs.readFileSync("supabase/bootstrap/0022_atomic_generation_failure.sql", "utf8");
  const reaped = [...sql.matchAll(/'(시간 초과 — [^']+)'/g)].map(([, message]) => message);
  assert.equal(reaped.length, 2);
  const reasons = [...fixed, ...reaped].map(d.failureReason);
  assert.equal(new Set(reasons).size, 5);
  assert.ok(!reasons.includes("기타 오류") && !reasons.includes("시간 초과"));
});

test("provider errors are grouped by what an operator would do", () => {
  assert.equal(d.failureReason("400 Your request was rejected by the safety system"), "AI 안전 정책에 막힘");
  assert.equal(d.failureReason("429 You exceeded your current quota, please check your plan"), "AI 계정 한도 소진(결제 확인 필요)");
  assert.equal(d.failureReason("429 Rate limit reached"), "AI 요청이 몰림");
  assert.equal(d.failureReason("401 Incorrect API key"), "AI 키 오류");
  assert.equal(d.failureReason("Request timed out."), "시간 초과");
  assert.equal(d.failureReason("503 upstream"), "AI 서버 오류");
  assert.equal(d.failureReason("odd"), "기타 오류");
  assert.equal(d.failureReason(null), "이유가 기록되지 않음");
  assert.deepEqual(d.countReasons(["429 rate limit", "odd", "Rate limit"]), [["AI 요청이 몰림", 2], ["기타 오류", 1]]);
});

test("a job is stuck after 20 quiet minutes or when its execution lease has ended", () => {
  assert.equal(d.isStuck({ status: "queued", updated_at: ago(19) }, now), false);
  assert.equal(d.isStuck({ status: "queued", updated_at: ago(21) }, now), true);
  assert.equal(d.isStuck({ status: "processing", updated_at: ago(3), execution_expires_at: ago(1) }, now), true);
  assert.equal(d.isStuck({ status: "failed", updated_at: ago(500) }, now), false);
});

test("the stage names where the job is or where it ended", () => {
  assert.equal(d.describeStage({ status: "queued", updated_at: ago(1) }, outbox(), now), "보내기 대기");
  assert.equal(d.describeStage({ status: "queued", updated_at: ago(1) }, outbox({ attempts: 3 }), now), "다시 보내는 중");
  assert.equal(d.describeStage({ status: "queued", updated_at: ago(30) }, outbox({ status: "sent" }), now), "전달 대기 · 멈춤");
  assert.equal(d.describeStage({ status: "processing", updated_at: ago(1), execution_stage: "submitted" }, undefined, now), "이미지 요청 중");
  assert.equal(d.describeStage({ status: "failed", updated_at: ago(1), execution_stage: "claimed" }, undefined, now), "생성 준비 단계에서 실패");
  assert.equal(d.describeStage({ status: "failed", updated_at: ago(1), execution_stage: null }, undefined, now), "시작 전 실패");
});

test("a failed job that kept the credit is flagged; a returned or free one is not", () => {
  const charge = { reason: "generation", delta: -20 }, refund = { reason: "refund", delta: 20 };
  assert.deepEqual(d.describeCredit("failed", [charge]), { label: "반환 안 됨", missing: true });
  assert.deepEqual(d.describeCredit("failed", [charge, refund]), { label: "반환됨", missing: false });
  assert.deepEqual(d.describeCredit("done", [charge]), { label: "20 차감", missing: false });
  assert.deepEqual(d.describeCredit("failed", []), { label: "차감 없음", missing: false });
});

test("every publish error the code or SQL can record has a label", () => {
  const codes = ["rate_limited", "queue_unavailable", "queue_rejected", "publish_error", "delivery_failed"];
  const source = fs.readFileSync("lib/jobs/publish.ts", "utf8") + fs.readFileSync("supabase/bootstrap/0023_generation_delivery.sql", "utf8");
  for (const code of codes) {
    assert.ok(source.includes(code), code);
    assert.doesNotMatch(d.describePublish(outbox({ last_error: code })), /알 수 없는/);
  }
  assert.equal(d.describePublish(undefined), "기록 없음");
});

test("the screen checks for an administrator first and never selects prompts, images or members", () => {
  const page = fs.readFileSync("app/(app)/admin/generations/page.tsx", "utf8");
  assert.ok(page.indexOf("if (!isAdmin(") < page.indexOf('db.from("generations").select("id,status'));
  const selected = [...page.matchAll(/\.select\("([^"]+)"/g)].flatMap(([, fields]) => fields.split(","));
  for (const field of ["prompt", "extra_prompt", "pose", "render_path", "result_path", "owner", "user_id", "email", "*"]) assert.ok(!selected.includes(field), field);
  assert.match(page, /redact\(row\.error_message\)/);
});
