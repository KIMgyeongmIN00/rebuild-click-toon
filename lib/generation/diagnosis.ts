/**
 * Reads where a generation is, or why it ended, for the admin screen. Pure: it only names what
 * the database already recorded. Members see lib/ui/friendly-error.ts instead.
 */
export type GenerationState = {
  status: string;
  error_message?: string | null;
  updated_at: string;
  execution_stage?: string | null;
  execution_expires_at?: string | null;
};
export type OutboxState = {
  mode: string | null; status: string; attempts: number; publish_round: number; last_error: string | null;
};
export type LedgerRow = { reason: string; delta: number };

/** Longer than one queue attempt (15 minutes) and equal to the reaper's limit for waiting jobs. */
export const STUCK_MINUTES = 20;

const STAGES: Record<string, string> = {
  claimed: "생성 준비",
  submitted: "이미지 요청",
  reserved: "결과 저장",
  stored: "완료 기록",
};
const PUBLISH_ERRORS: Record<string, string> = {
  rate_limited: "QStash 요청 한도 초과",
  queue_unavailable: "QStash 장애",
  queue_rejected: "QStash가 요청을 거절함",
  publish_error: "QStash에 연결하지 못함",
  delivery_failed: "앱이 작업을 받지 못함(DLQ)",
};

// First match wins: our own fixed messages, then the provider's.
const REASONS: [RegExp, string][] = [
  [/작업 큐 전달 실패/, "큐로 보내지 못함"],
  [/작업이 시작되지 않음/, "20분 동안 시작되지 않음"],
  [/워커 응답 없음/, "실행 중 응답이 끊김"],
  [/요청 결과를 확인하지 못함/, "이미지 요청 결과를 알 수 없음(비용 확인 필요)"],
  [/결과 저장 실패/, "결과 이미지를 저장하지 못함"],
  [/수동 정리/, "운영자가 정리함"],
  [/content.?policy|moderation|safety/i, "AI 안전 정책에 막힘"],
  [/insufficient_quota|billing|exceeded your current quota/i, "AI 계정 한도 소진(결제 확인 필요)"],
  [/429|rate.?limit/i, "AI 요청이 몰림"],
  [/\b401\b|api key|unauthorized/i, "AI 키 오류"],
  [/시간 초과|time(?:d)?.?out|aborted/i, "시간 초과"],
  [/\b5\d\d\b|connection error|fetch failed/i, "AI 서버 오류"],
];

export function failureReason(message: string | null | undefined): string {
  if (!message) return "이유가 기록되지 않음";
  return REASONS.find(([pattern]) => pattern.test(message))?.[1] ?? "기타 오류";
}

/** Failure reasons with their counts, most frequent first. */
export function countReasons(messages: (string | null)[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const message of messages) counts.set(failureReason(message), (counts.get(failureReason(message)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

export function isStuck(row: GenerationState, now: number): boolean {
  if (row.status !== "queued" && row.status !== "processing") return false;
  if (row.status === "processing" && row.execution_expires_at && Date.parse(row.execution_expires_at) <= now) return true;
  return now - Date.parse(row.updated_at) > STUCK_MINUTES * 60_000;
}

export function describeStage(row: GenerationState, outbox: OutboxState | undefined, now: number): string {
  const stage = row.execution_stage ? STAGES[row.execution_stage] : undefined;
  if (row.status === "done") return "완료";
  if (row.status === "failed") return stage ? `${stage} 단계에서 실패` : "시작 전 실패";
  const stuck = isStuck(row, now);
  if (row.status === "processing") return `${stage ? `${stage} 중` : "실행 중"}${stuck ? " · 멈춤" : ""}`;
  if (outbox?.status === "sent") return `전달 대기${stuck ? " · 멈춤" : ""}`;
  return `${outbox && outbox.attempts > 1 ? "다시 보내는 중" : "보내기 대기"}${stuck ? " · 멈춤" : ""}`;
}

export function describePublish(outbox: OutboxState | undefined): string {
  if (!outbox?.mode) return "기록 없음";
  if (outbox.mode === "demo") return "시연(보내지 않음)";
  const error = outbox.last_error ? PUBLISH_ERRORS[outbox.last_error] ?? "알 수 없는 오류" : null;
  return `${outbox.attempts}회 시도${error ? ` · ${error}` : ""}`;
}

export type CreditState = { label: string; missing: boolean };
export function describeCredit(status: string, ledger: LedgerRow[]): CreditState {
  const charge = ledger.find((row) => row.reason === "generation");
  if (!charge) return { label: "차감 없음", missing: false };
  if (ledger.some((row) => row.reason === "refund")) return { label: "반환됨", missing: false };
  return status === "failed" ? { label: "반환 안 됨", missing: true } : { label: `${Math.abs(charge.delta)} 차감`, missing: false };
}
