import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PLANS } from "@/lib/payments/monthly-plans";
import { payAppConfig } from "@/lib/payments/payapp";
import { getSessionUser } from "@/lib/supabase/session";
import { PayAppButton } from "@/components/payments/payapp-button";

export const dynamic = "force-dynamic";

/** S19 플랜 결제: one-month passes through PayApp, open only when its keys are set. */
export default async function ChargePage() {
  const enabled = payAppConfig() !== null;
  const signedIn = !!(await getSessionUser());
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-8">
      <h1 className="mb-2 text-xl font-semibold">플랜 결제</h1>
      <p className="mb-6 text-sm text-[var(--muted)]">
        무료 플랜으로는 최대 10크레딧(생성 10회)을 쓸 수 있고, 쓴 크레딧은 24시간 뒤 1개씩 다시 채워집니다.
      </p>
      <div className="mb-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm leading-relaxed">
        <strong>이용 안내</strong>
        {enabled
          ? <p className="mt-1">플랜은 1개월 이용권입니다. 결제가 확인되면 바로 플랜이 적용되고 그 달의 크레딧이 지급되며, 자동으로 갱신되지 않습니다. 결제는 페이앱 결제창에서 진행됩니다.</p>
          : <p className="mt-1">아직 결제를 받지 않습니다. 결제가 연결되면 아래 플랜을 1개월 이용권으로 구매할 수 있어요.</p>}
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {PLANS.map((plan) => (
          <Card key={plan.id}>
            <CardHeader><CardTitle className="text-base">{plan.name}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="text-2xl font-semibold">₩{plan.price.toLocaleString()} <span className="text-sm font-normal text-[var(--muted)]">/ 1개월</span></p>
              <p className="text-sm text-[var(--muted)]">{plan.credits.toLocaleString("ko-KR")} 크레딧 지급</p>
              {enabled ? <PayAppButton planId={plan.id} label="결제하기" signedIn={signedIn} /> : <Button disabled className="w-full">결제 준비 중</Button>}
            </CardContent>
          </Card>
        ))}
      </div>
      <p className="mt-6 text-xs text-[var(--muted)]">
        환불은 <Link href="/policy/refund" className="underline">환불 정책</Link>을 따릅니다.
      </p>
      <Link className="mt-4 inline-block text-sm text-[var(--accent)] underline" href="/workshop">작업실로 돌아가기</Link>
    </main>
  );
}
