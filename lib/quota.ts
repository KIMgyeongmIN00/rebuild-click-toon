// 정책 값은 DB가 정한다: 가격·지급량·무료 횟수는 plans, 단가·회복 시간·시간당 횟수는 service_policy(0031). 아래 숫자는 현재 값이다.
// 무료: 생성 횟수로 안내(최대 3회, 0032, 쓴 시점에서 24시간 뒤 1회씩 돌아옴, 0005) · 크레딧은 유료 이용권 전용 재화(0010):
// 포즈 이미지 생성 20크레딧, AI 컨셉아트 생성 10크레딧 · 관리자: 개발자만 부여, 무제한.
// DB 내부 이름(daily_free_credits, free 등)은 그대로 두고 사용자에게 보이는 이름만 "무료 생성"이다.

import { DEFAULT_POLICY } from "@/lib/service-policy";

export type PlanKind = "free" | "paid" | "admin";

/** Shape returned by the credit_status RPC and /api/quota. */
export type CreditStatus = {
  plan: { id: string; name: string; kind: PlanKind; dailyFreeCredits: number; monthlyCredits: number; periodEnd: string | null };
  /** Admin plan: generations are not charged. */
  unlimited: boolean;
  /** Paid credits one pose image costs. */
  cost: number;
  /** Paid credits one AI concept art costs. */
  conceptCost: number;
  /** Free generations usable now (a due refill is already counted). Shown as "무료 생성 N회". */
  free: number;
  /** When the next spent free credit comes back; null when none is in use or the plan has none. */
  freeRefillAt: string | null;
  /** Hours until a used free generation comes back; absent until bootstrap/0031 is applied. */
  freeReturnHours?: number;
  /** Paid credits (subscription and purchases). */
  paid: number;
};

/** How many new generations the balance allows right now; null means unlimited. */
export function generationsLeft(status: CreditStatus, kind: "pose" | "concept" = "pose"): number | null {
  if (status.unlimited) return null;
  const cost = kind === "concept" ? status.conceptCost ?? 10 : status.cost;
  return status.free + Math.floor(status.paid / Math.max(1, cost));
}

/** One-line balance for badges: free generations on the free plan, credits on a pass. */
export function balanceLabel(status: CreditStatus): string {
  if (status.unlimited) return `${status.plan.name} · 무제한`;
  if (status.plan.kind === "free" || status.paid === 0) return `무료 생성 ${status.free}회`;
  return `보유 ${status.paid.toLocaleString("ko-KR")} 크레딧`;
}

/** "쓴 1회는 24시간 뒤" — the hours a member's used free generation takes to come back. */
export const returnHours = (status: CreditStatus) => status.freeReturnHours ?? DEFAULT_POLICY.freeReturnHours;

export function priceNote({cost, conceptCost}: Pick<CreditStatus, "cost" | "conceptCost">) {
  return `포즈 이미지 생성 1회 ${cost}크레딧 · AI 컨셉아트 생성 1회 ${conceptCost}크레딧`;
}
