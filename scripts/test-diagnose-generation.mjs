// Verdicts of the stuck-generation diagnosis: node --test scripts/test-diagnose-generation.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnose } from "./diagnose-generation.mjs";

const now = Date.parse("2026-12-02T08:00:00Z");
const row = (status, minutesAgo, error_message = null) => ({ status, error_message, updated_at: new Date(now - minutesAgo * 60_000).toISOString() });
const events = (...states) => states.map((state, time) => {
  const [name, code] = state.split(" ");
  return { state: name, time, responseStatus: code ? Number(code) : undefined };
});

test("a queued job with no QStash message was never published (the 2026-12-02 case)", () => {
  const result = diagnose(row("queued", 55), [], now);
  assert.match(result.verdict, /QStash에 메시지가 없다/);
  assert.match(result.next, /회수 작업/);
  assert.match(diagnose(row("queued", 1), [], now).next, /발행 직후/);
});

test("a queued job QStash delivered but nobody claimed points at the run route", () => {
  assert.match(diagnose(row("queued", 30), events("CREATED", "ACTIVE", "ERROR 401", "RETRY", "ACTIVE", "FAILED 401"), now).verdict, /응답 401/);
  assert.match(diagnose(row("queued", 2), events("CREATED", "ACTIVE"), now).verdict, /전달 대기/);
});

test("a long processing job is past the 15-minute attempt limit", () => {
  assert.match(diagnose(row("processing", 40), [], now).verdict, /15분을 넘었다/);
  assert.equal(diagnose(row("processing", 2), [], now).next, null);
});

test("failed jobs are told apart by the message their cleanup stored", () => {
  assert.match(diagnose(row("failed", 0, "작업 큐 전달 실패 — 생성을 시작하지 못함"), [], now).verdict, /dispatchGeneration/);
  assert.match(diagnose(row("failed", 0, "시간 초과 — 작업이 시작되지 않음 (backstop reaper)"), [], now).verdict, /20분/);
  assert.match(diagnose(row("failed", 0, "시간 초과 — 워커 응답 없음 (backstop reaper)"), [], now).verdict, /150분/);
  assert.match(diagnose(row("failed", 0, "시간 초과 — 작업 큐 전달 실패 (수동 정리)"), [], now).verdict, /수동/);
});

test("a done job that needed a retry is flagged, a clean one is not", () => {
  assert.match(diagnose(row("done", 0), events("CREATED", "ACTIVE", "ERROR 500", "RETRY", "ACTIVE", "DELIVERED 200"), now).verdict, /재시도로 성공/);
  assert.deepEqual(diagnose(row("done", 0), events("CREATED", "ACTIVE", "DELIVERED 200"), now), { verdict: "정상 완료", next: null });
});
