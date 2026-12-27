"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PlanCatalog } from "@/lib/payments/monthly-plans";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { quotaQuery } from "@/lib/data/queries";
import { priceNote, returnHours } from "@/lib/quota";

/** S27 플랜: the current plan and the one-month passes, bought on /pricing. */
export function PlanPanel() {
  const quota = useQuery(quotaQuery).data;
  const { data: catalog, isError } = useQuery({
    queryKey: ["payment-plans"],
    queryFn: async (): Promise<PlanCatalog> => {
      const response = await fetch("/api/payments/plans", { cache: "no-store" });
      if (!response.ok) throw new Error(FRIENDLY.planInfo);
      return response.json();
    },
  });
  const badge = !quota ? null : quota.unlimited ? "생성 무제한 · 개발자 지정" : quota.plan.kind === "free" ? `무료 생성 ${quota.plan.dailyFreeCredits}회 · 쓴 1회는 ${returnHours(quota)}시간 뒤 다시 채워져요` : `${quota.plan.monthlyCredits.toLocaleString("ko-KR")} 크레딧 · 1개월 이용권`;
  const until = quota?.plan.kind === "paid" && quota.plan.periodEnd ? new Date(quota.plan.periodEnd).toLocaleDateString("ko-KR") : null;
  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[var(--muted)]">현재 플랜</p>
            <p className="mt-1 text-xl font-semibold">{quota?.plan.name ?? "…"}</p>
          </div>
          {badge && <span className="rounded-full bg-[var(--accent)]/10 px-3 py-1 text-xs font-medium text-[var(--accent)]">{badge}</span>}
        </div>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div className="rounded-xl bg-[var(--background)] px-4 py-3"><dt className="text-xs text-[var(--muted)]">이용 기간</dt><dd>{until ? `${until}까지 (자동 갱신 없음)` : "—"}</dd></div>
          <div className="rounded-xl bg-[var(--background)] px-4 py-3"><dt className="text-xs text-[var(--muted)]">{quota?.plan.kind === "paid" ? "남은 크레딧" : "남은 무료 생성"}</dt><dd className=" tabular-nums">{!quota ? "—" : quota.unlimited ? "무제한" : quota.plan.kind === "paid" ? `${quota.paid.toLocaleString("ko-KR")} 크레딧` : `${quota.free}회`}</dd></div>
        </dl>
      </section>

      <section aria-labelledby="plans-title" className="space-y-2">
        <h2 id="plans-title" className="text-sm font-semibold">1개월 이용권</h2>
        {!catalog ? <p role="status">{isError ? FRIENDLY.planInfo : "요금제를 불러오고 있어요."}</p> : <>
          <ul className="grid gap-3 sm:grid-cols-3">
            {catalog.plans.map((plan) => (
              <li key={plan.id} className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] p-4">
                <div>
                  <p className="font-semibold">{plan.name}</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">{plan.price.toLocaleString("ko-KR")}원<span className="text-xs font-normal text-[var(--muted)]"> / 1개월 · 부가세 포함</span></p>
                </div>
                <p className="flex items-center gap-1 text-sm"><Check size={14} className="text-[var(--accent)]" aria-hidden="true" /> {plan.credits.toLocaleString("ko-KR")} 크레딧 (포즈 생성 {Math.floor(plan.credits / catalog.cost)}회분)</p>
                <Link href="/pricing" className="mt-auto"><Button type="button" size="sm" className="w-full">요금제에서 구매하기</Button></Link>
              </li>
            ))}
          </ul>
          <p className="text-xs leading-relaxed text-[var(--muted)]">
            크레딧은 유료 이용권에서만 쓰는 단위예요. {priceNote(catalog)}. 이용권은 자동으로 갱신되지 않고, 이용 중에는 다른 이용권을 살 수 없어요.
          </p>
        </>}
      </section>
    </div>
  );
}
