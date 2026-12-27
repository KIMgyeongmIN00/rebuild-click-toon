import type { Metadata } from "next";
import { pageOpenGraph } from "@/lib/seo/site";
import Link from "next/link";
import { Check } from "lucide-react";
import { PLANS } from "@/lib/payments/monthly-plans";
import { PlanAction } from "@/components/payments/plan-action";

const TITLE = "요금제 - 무료 생성 10회(쓴 1회는 24시간 뒤 회복), 1개월 이용권 안내";
const DESCRIPTION =
  "클릭툰은 가입하면 무료 생성 10회를 쓸 수 있고, 쓴 1회는 24시간 뒤 다시 채워집니다. 유료 플랜은 Basic 39,000원·Pro 79,000원·Studio 149,000원(부가세 포함)의 1개월 이용권으로, 크레딧으로 포즈 이미지 생성(1회 20크레딧)과 AI 컨셉아트 생성(1회 10크레딧)을 합니다.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/pricing" },
  openGraph: pageOpenGraph("/pricing", TITLE, DESCRIPTION),
};

// 검색엔진에 보이는 내용은 미리 만들어 두고 하루에 한 번 다시 만든다. 결제 상태는 PlanAction이 따로 묻는다.
export const revalidate = 86400;

/**
 * S19 요금제 and checkout in one page: one-month passes through PayApp, bought right
 * from each plan card (/charge redirects here).
 */
export default function PricingPage() {
  return (
    <main className="mx-auto w-full max-w-5xl space-y-8 px-5 py-10 sm:px-8 sm:py-14">
      <div className="space-y-2 text-center">
        <p className="text-xs font-semibold tracking-[0.14em] text-[var(--accent)]">PRICING</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">요금제</h1>
        <p className="text-sm text-[var(--muted)]">가입하면 무료 생성 10회를 쓸 수 있어요. 1회를 쓰면 그 1회는 24시간 뒤 다시 채워져요. 유료 플랜은 자동 갱신 없는 1개월 이용권이고, 크레딧으로 생성해요.</p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-3">
        {PLANS.map((plan) => (
          <li key={plan.id} className="flex flex-col gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <div>
              <p className="text-lg font-semibold">{plan.name}</p>
              <p className="text-xs text-[var(--muted)]">{plan.summary}</p>
            </div>
            <p className="text-2xl font-semibold tabular-nums">{plan.price.toLocaleString("ko-KR")}원<span className="text-sm font-normal text-[var(--muted)]"> / 1개월 이용권 · 부가세 포함</span></p>
            <p className="flex items-center gap-1 text-sm"><Check size={15} className="text-[var(--accent)]" aria-hidden="true" /> {plan.credits.toLocaleString("ko-KR")} 크레딧 (포즈 생성 {Math.floor(plan.credits / 20)}회분)</p>
            <div className="mt-auto"><PlanAction plan={plan} /></div>
          </li>
        ))}
      </ul>
      <p className="text-center text-xs text-[var(--muted)]">
        포즈 이미지 생성 1회 20크레딧, AI 컨셉아트 생성 1회 10크레딧이 차감돼요. 결제가 확인되면 바로 플랜이 적용되고 크레딧이 지급돼요. 자동으로 갱신되지 않고, 남은 유료 크레딧은 이용 기간이 끝나면 사라져요. 결제는 페이앱 결제창에서 진행되며 환불은 <Link href="/policy/refund" className="underline">환불 정책</Link>을 따릅니다.
      </p>
      <div className="rounded-2xl bg-[var(--surface)] p-5 text-center text-sm">
        <p>무료 플랜은 결제 없이 무료 생성 10회를 쓸 수 있어요. 포즈 생성 · 컨셉아트 모두 1회씩 쓰고, 쓴 1회는 24시간 뒤 다시 채워져요.</p>
        <Link href="/workshop" className="mt-3 inline-block rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)]">바로 만들어 보기</Link>
      </div>
    </main>
  );
}
