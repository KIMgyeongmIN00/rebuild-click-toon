import type { Metadata } from "next";
import { pageOpenGraph } from "@/lib/seo/site";
import Link from "next/link";
import { Check } from "lucide-react";
import { PLANS } from "@/lib/payments/monthly-plans";

const TITLE = "요금제 - 무료 10회(24시간 뒤 1개씩 회복), 유료 플랜 안내";
const DESCRIPTION =
  "클릭툰은 가입하면 무료 플랜으로 최대 10크레딧(생성 10회)을 쓸 수 있고, 쓴 크레딧은 24시간 뒤 1개씩 다시 채워집니다. 유료 플랜은 Basic 39,000원·Pro 79,000원·Studio 149,000원(부가세 포함)의 1개월 이용권입니다.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/pricing" },
  openGraph: pageOpenGraph("/pricing", TITLE, DESCRIPTION),
};

/** S19 요금제: public plan list. Subscriptions are not open yet. */
export default function PricingPage() {
  return (
    <main className="mx-auto w-full max-w-5xl space-y-8 px-5 py-10 sm:px-8 sm:py-14">
      <div className="space-y-2 text-center">
        <p className="text-xs font-semibold tracking-[0.14em] text-[var(--accent)]">PRICING</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">요금제</h1>
        <p className="text-sm text-[var(--muted)]">가입하면 무료 플랜으로 최대 10크레딧(생성 10회)을 쓸 수 있어요. 쓴 크레딧은 24시간 뒤 1개씩 다시 채워져요. 유료 플랜은 자동 갱신 없는 1개월 이용권이에요.</p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-3">
        {PLANS.map((plan) => (
          <li key={plan.id} className="flex flex-col gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <div>
              <p className="text-lg font-semibold">{plan.name}</p>
              <p className="text-xs text-[var(--muted)]">{plan.summary}</p>
            </div>
            <p className="text-2xl font-semibold tabular-nums">{plan.price.toLocaleString("ko-KR")}원<span className="text-sm font-normal text-[var(--muted)]"> / 1개월 이용권 · 부가세 포함</span></p>
            <p className="flex items-center gap-1.5 text-sm"><Check size={15} className="text-[var(--accent)]" aria-hidden="true" /> {plan.credits.toLocaleString("ko-KR")} 크레딧 (이용 기간 동안 사용)</p>
            <Link href="/charge" className="mt-auto rounded-xl bg-[var(--surface-2)] px-4 py-2.5 text-center text-sm font-medium transition hover:bg-[var(--accent)]/15">이용권 보기</Link>
          </li>
        ))}
      </ul>
      <div className="rounded-2xl bg-[var(--surface)] p-5 text-center text-sm">
        <p>무료 플랜은 결제 없이 최대 10회까지 쓸 수 있어요. 생성 1회에 1크레딧이 차감되고, 그 크레딧은 24시간 뒤 다시 채워져요.</p>
        <Link href="/workshop" className="mt-3 inline-block rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)]">바로 만들어 보기</Link>
      </div>
    </main>
  );
}
