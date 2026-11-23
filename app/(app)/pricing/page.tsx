import Link from "next/link";
import { Check } from "lucide-react";
import { PLANS } from "@/lib/payments/monthly-plans";

export const metadata = { title: "요금제 · 클릭툰" };

/** S19 요금제: public plan list. Subscriptions are not open yet. */
export default function PricingPage() {
  return (
    <main className="mx-auto w-full max-w-5xl space-y-8 px-5 py-10 sm:px-8 sm:py-14">
      <div className="space-y-2 text-center">
        <p className="text-xs font-semibold tracking-[0.14em] text-[var(--accent)]">PRICING</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">요금제</h1>
        <p className="text-sm text-[var(--muted)]">매달 크레딧을 받아 포즈 이미지를 만들어요. 지금은 베타 기간이라 가입하면 무제한으로 쓸 수 있어요.</p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-3">
        {PLANS.map((plan) => (
          <li key={plan.id} className="flex flex-col gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <div>
              <p className="text-lg font-semibold">{plan.name}</p>
              <p className="text-xs text-[var(--muted)]">{plan.summary}</p>
            </div>
            <p className="text-2xl font-semibold tabular-nums">{plan.price.toLocaleString("ko-KR")}원<span className="text-sm font-normal text-[var(--muted)]"> / 월</span></p>
            <p className="flex items-center gap-1.5 text-sm"><Check size={15} className="text-[var(--accent)]" aria-hidden="true" /> 매달 {plan.credits.toLocaleString("ko-KR")} 크레딧</p>
            <span className="mt-auto rounded-xl bg-[var(--surface-2)] px-4 py-2.5 text-center text-sm text-[var(--muted)]">곧 열려요</span>
          </li>
        ))}
      </ul>
      <div className="rounded-2xl bg-[var(--surface)] p-5 text-center text-sm">
        <p>베타 기간에는 결제 없이 무제한으로 만들 수 있어요.</p>
        <Link href="/workshop" className="mt-3 inline-block rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)]">바로 만들어 보기</Link>
      </div>
    </main>
  );
}
