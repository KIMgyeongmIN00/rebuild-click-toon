// 플랜·크레딧 정책은 DB(supabase/bootstrap/0004_plans_and_daily_credits.sql)가 단일 진실 공급원이다.
// 무료: 24시간마다 10크레딧으로 다시 채움 · 유료: 결제 완료 주문으로만 활성화 · 관리자: 개발자만 부여, 무제한.

export type PlanKind = "free" | "paid" | "admin";

/** Shape returned by the credit_status RPC and /api/quota. */
export type CreditStatus = {
  plan: { id: string; name: string; kind: PlanKind; dailyFreeCredits: number; monthlyCredits: number; periodEnd: string | null };
  /** Admin plan: generations are not charged. */
  unlimited: boolean;
  /** Credits one new generation costs. */
  cost: number;
  /** Free credits usable now (a due refill is already counted). */
  free: number;
  /** When free credits refill next; null when a refill is due at the next generation or the plan has none. */
  freeRefillAt: string | null;
  /** Paid credits (subscription and purchases). */
  paid: number;
};

/** How many new generations the balance allows right now; null means unlimited. */
export function generationsLeft(status: CreditStatus): number | null {
  if (status.unlimited) return null;
  return Math.floor((status.free + status.paid) / Math.max(1, status.cost));
}
