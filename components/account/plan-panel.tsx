"use client";

import { useT } from "@/lib/i18n/client";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import type { PlanCatalog } from "@/lib/payments/monthly-plans";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { quotaQuery } from "@/lib/data/queries";
import { priceNote, returnHours } from "@/lib/quota";

/** S27 플랜: the current plan and the one-month passes, bought on /pricing. */
export function PlanPanel() {
  const t = useT();
  const quota = useQuery(quotaQuery).data;
  const { data: catalog, isError } = useQuery({
    queryKey: ["payment-plans"],
    queryFn: async (): Promise<PlanCatalog> => {
      const response = await fetch("/api/payments/plans", { cache: "no-store" });
      if (!response.ok) throw new Error(FRIENDLY.planInfo);
      return response.json();
    },
  });
  const badge = !quota ? null : quota.unlimited ? t("생성 무제한 · 개발자 지정") : quota.plan.kind === "free" ? t("무료 생성 {0}회 · 쓴 1회는 {1}시간 뒤 다시 채워져요", quota.plan.dailyFreeCredits, returnHours(quota)) : t("{0} 크레딧 · 1개월 이용권", quota.plan.monthlyCredits.toLocaleString(t.tag));
  const until = quota?.plan.kind === "paid" && quota.plan.periodEnd ? new Date(quota.plan.periodEnd).toLocaleDateString(t.tag) : null;
  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[var(--muted)]">{t("현재 플랜")}</p>
            <p className="mt-1 text-xl font-semibold">{t(quota?.plan.name) || "…"}</p>
          </div>
          {badge && <span className="rounded bg-[var(--accent)]/10 px-3 py-1 text-xs font-medium text-[var(--accent)]">{badge}</span>}
        </div>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div className="rounded-lg bg-[var(--background)] px-4 py-3"><dt className="text-xs text-[var(--muted)]">{t("이용 기간")}</dt><dd>{until ? t("{0}까지 (자동 갱신 없음)", t(until)) : "—"}</dd></div>
          <div className="rounded-lg bg-[var(--background)] px-4 py-3"><dt className="text-xs text-[var(--muted)]">{quota?.plan.kind === "paid" ? t("남은 크레딧") : t("남은 무료 생성")}</dt><dd className=" tabular-nums">{!quota ? "—" : quota.unlimited ? t("무제한") : quota.plan.kind === "paid" ? t("{0} 크레딧", quota.paid.toLocaleString(t.tag)) : t("{0}회", quota.free)}</dd></div>
        </dl>
      </section>

      <section aria-labelledby="plans-title" className="space-y-2">
        <h2 id="plans-title" className="text-sm font-semibold">{t("1개월 이용권")}</h2>
        {!catalog ? <p role="status">{isError ? t(FRIENDLY.planInfo) : t("요금제를 불러오고 있어요.")}</p> : <>
          <ul className="grid gap-3 sm:grid-cols-3">
            {catalog.plans.map((plan) => (
              <li key={plan.id} className="flex flex-col gap-3 rounded-lg border border-[var(--border)] p-4">
                <div>
                  <p className="font-semibold">{t(plan.name)}</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">{t("{0}원", plan.price.toLocaleString(t.tag))}<span className="text-xs font-normal text-[var(--muted)]"> {t("/ 1개월 · 부가세 포함")}</span></p>
                </div>
                <p className="flex items-center gap-1 text-sm"><Check size={14} className="text-[var(--accent)]" aria-hidden="true" /> {t("{0} 크레딧 (포즈 생성 {1}회분)", plan.credits.toLocaleString(t.tag), Math.floor(plan.credits / catalog.cost))}</p>
                <ButtonLink href="/pricing" size="sm" className="mt-auto w-full">{t("요금제에서 구매하기")}</ButtonLink>
              </li>
            ))}
          </ul>
          <p className="text-xs leading-relaxed text-[var(--muted)]">
            {t("크레딧은 유료 이용권에서만 쓰는 단위예요. {0}. 이용권은 자동으로 갱신되지 않고, 이용 중에는 다른 이용권을 살 수 없어요.", t(priceNote(catalog)))}
          </p>
        </>}
      </section>
    </div>
  );
}
