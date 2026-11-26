"use client";

import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PLANS } from "@/lib/payments/monthly-plans";
import { quotaQuery } from "@/lib/data/queries";

/** S27 플랜 변경 · 해지. Shows the plans; changes open with subscription payments. */
export function PlanPanel() {
  const quota = useQuery(quotaQuery).data;
  const badge = !quota ? null : quota.unlimited ? "생성 무제한 · 개발자 지정" : quota.plan.kind === "free" ? "최대 10크레딧 · 24시간 뒤 1개씩 회복" : `매달 ${quota.plan.monthlyCredits.toLocaleString("ko-KR")} 크레딧`;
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
          <div className="rounded-xl bg-[var(--background)] px-4 py-3"><dt className="text-xs text-[var(--muted)]">다음 결제</dt><dd className="mt-0.5">—</dd></div>
          <div className="rounded-xl bg-[var(--background)] px-4 py-3"><dt className="text-xs text-[var(--muted)]">결제 카드</dt><dd className="mt-0.5">—</dd></div>
        </dl>
      </section>

      <section aria-labelledby="plans-title" className="space-y-2">
        <h2 id="plans-title" className="text-sm font-semibold">월 구독 플랜</h2>
        <ul className="grid gap-3 sm:grid-cols-3">
          {PLANS.map((plan) => (
            <li key={plan.id} className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] p-4">
              <div>
                <p className="font-semibold">{plan.name}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{plan.price.toLocaleString("ko-KR")}원<span className="text-xs font-normal text-[var(--muted)]"> / 월</span></p>
              </div>
              <p className="flex items-center gap-1.5 text-sm"><Check size={14} className="text-[var(--accent)]" aria-hidden="true" /> 매달 {plan.credits.toLocaleString("ko-KR")} 크레딧</p>
              <Button type="button" size="sm" disabled className="mt-auto">곧 열려요</Button>
            </li>
          ))}
        </ul>
        <p className="text-xs leading-relaxed text-[var(--muted)]">
          구독이 열리면 올리기는 오늘 바로 적용(차액 결제, 크레딧 차이 즉시 지급), 내리기는 다음 결제일에 적용돼요.
        </p>
      </section>

      <section aria-labelledby="cancel-title" className="space-y-2 rounded-2xl border border-dashed border-[var(--border)] p-5">
        <h2 id="cancel-title" className="text-sm font-semibold">구독 해지</h2>
        <p className="text-xs leading-relaxed text-[var(--muted)]">
          해지는 예약으로 진행돼 이용 기간 끝까지 쓸 수 있고, 그 전까지 해지를 취소할 수 있어요. 추가로 산 크레딧은 해지 후에도 만료일까지 쓸 수 있어요.
        </p>
        <Button type="button" variant="secondary" size="sm" disabled>해지 예약 (구독 중에만)</Button>
      </section>
    </div>
  );
}
