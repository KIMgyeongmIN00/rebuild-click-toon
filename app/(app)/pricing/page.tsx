import type { Metadata } from "next";
import { jsonLd, pageOpenGraph, SITE_NAME, SITE_URL } from "@/lib/seo/site";
import Link from "next/link";
import { Check } from "lucide-react";
import { readPlanCatalog } from "@/lib/payments/catalog";
import { readServicePolicy } from "@/lib/server/service-policy";
import { priceNote } from "@/lib/quota";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { payAppConfig, paymentsOpenFor } from "@/lib/payments/payapp";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { Button } from "@/components/ui/button";
import { PayAppButton } from "@/components/payments/payapp-button";

export async function generateMetadata(): Promise<Metadata> {
  const { freeGenerations, freeReturnHours } = await readServicePolicy();
  const title = `요금제 - 무료 생성 ${freeGenerations}회(쓴 1회는 ${freeReturnHours}시간 뒤 회복), 1개월 이용권 안내`;
  const description = `클릭툰은 가입하면 무료 생성 ${freeGenerations}회를 쓸 수 있고, 쓴 1회는 ${freeReturnHours}시간 뒤 다시 채워집니다. 유료 플랜은 포즈 이미지와 AI 컨셉아트를 만들 수 있는 1개월 이용권입니다. 요금과 생성 단가를 확인하세요.`;
  return { title, description, alternates: { canonical: "/pricing" }, openGraph: pageOpenGraph("/pricing", title, description) };
}

export const dynamic = "force-dynamic";

/**
 * S19 요금제 and checkout in one page: one-month passes through PayApp, bought right
 * from each plan card (/charge redirects here). Buttons open only when PayApp's keys
 * are set and the viewer may pay (PAYAPP_OPEN / PAYAPP_TESTERS).
 */
export default async function PricingPage() {
  const [user, catalog, policy] = await Promise.all([getSessionUser(), readPlanCatalog(), readServicePolicy()]);
  const enabled = paymentsOpenFor(payAppConfig(), user?.email);
  // One pass at a time: while one is active, show until when instead of the buttons.
  const sb = serverSupabase();
  const activeOrder = user && enabled ? (await sb.rpc("active_paid_order", { p_owner: user.id })).data as string | null : null;
  const activePlan = activeOrder ? (await sb.from("user_plans").select("current_period_end,plans(name)").eq("user_id", user!.id).maybeSingle()).data : null;
  const activeUntil = activePlan?.current_period_end ? new Date(activePlan.current_period_end) : null;
  const activeName = (activePlan?.plans as { name?: string } | null)?.name ?? "";
  return (
    <main className="mx-auto w-full max-w-5xl space-y-8 px-5 py-10 sm:px-8 sm:py-14">
      {catalog && enabled && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd({
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: SITE_NAME,
        applicationCategory: "DesignApplication",
        operatingSystem: "Web",
        offers: catalog.plans.map((plan) => ({
          "@type": "Offer", name: plan.name, price: plan.price, priceCurrency: "KRW",
          url: `${SITE_URL}/pricing`, availability: "https://schema.org/InStock",
          description: `1개월 이용권 · ${plan.credits.toLocaleString("ko-KR")} 크레딧 · 부가세 포함`,
        })),
      }) }} />}
      <div className="space-y-2 text-left">
        <p className="text-xs font-semibold text-[var(--accent)]">PRICING</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">요금제</h1>
        <p className="text-sm text-[var(--muted)]">가입하면 무료 생성 {policy.freeGenerations}회를 쓸 수 있어요. 1회를 쓰면 그 1회는 {policy.freeReturnHours}시간 뒤 다시 채워져요. 유료 플랜은 자동 갱신 없는 1개월 이용권이고, 크레딧으로 생성해요.</p>
      </div>
      {!catalog ? <p role="status" className="text-left">{FRIENDLY.planInfo}</p> : <>
        <ul className="grid gap-4 sm:grid-cols-3">
          {catalog.plans.map((plan) => (
            <li key={plan.id} className="flex flex-col gap-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
              <div>
                <p className="text-lg font-semibold">{plan.name}</p>
                <p className="text-xs text-[var(--muted)]">{plan.summary}</p>
              </div>
              <p className="text-2xl font-semibold tabular-nums">{plan.price.toLocaleString("ko-KR")}원<span className="text-sm font-normal text-[var(--muted)]"> / 1개월 이용권 · 부가세 포함</span></p>
              <p className="flex items-center gap-1 text-sm"><Check size={15} className="text-[var(--accent)]" aria-hidden="true" /> {plan.credits.toLocaleString("ko-KR")} 크레딧 (포즈 생성 {Math.floor(plan.credits / catalog.cost)}회분)</p>
              <div className="mt-auto">
                {!enabled ? <Button disabled className="w-full">결제 준비 중</Button>
                  : activeUntil ? <Button disabled className="w-full">{activeName} 이용 중 · {activeUntil.toLocaleDateString("ko-KR")}까지</Button>
                  : <PayAppButton plan={plan} priceNote={priceNote(catalog)} signedIn={!!user} />}
              </div>
            </li>
          ))}
        </ul>
        <p className="text-left text-xs text-[var(--muted)]">
          {priceNote(catalog)}이 차감돼요. 결제가 확인되면 바로 플랜이 적용되고 크레딧이 지급돼요. 자동으로 갱신되지 않고, 남은 유료 크레딧은 이용 기간이 끝나면 사라져요. 결제는 페이앱 결제창에서 진행되며 환불은 <Link href="/policy/refund" className="underline">환불 정책</Link>을 따릅니다.
        </p>
      </>}
      <div className="rounded-lg bg-[var(--surface)] p-5 text-left text-sm">
        <p>무료 플랜은 결제 없이 무료 생성 {policy.freeGenerations}회를 쓸 수 있어요. 포즈 생성 · 컨셉아트 모두 1회씩 쓰고, 쓴 1회는 {policy.freeReturnHours}시간 뒤 다시 채워져요.</p>
        <Link href="/workshop" className="mt-3 inline-block rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)]">바로 만들어 보기</Link>
      </div>
    </main>
  );
}
