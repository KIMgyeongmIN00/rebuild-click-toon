import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SUBSCRIPTION_PLANS } from "@/lib/payments/plans";

export default function ChargePage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-8">
      <h1 className="mb-2 text-xl font-semibold">구독 플랜</h1>
      <p className="mb-6 text-sm text-[var(--muted)]">
        베타 기간에는 결제를 받지 않습니다. 가입 회원에게 무제한 생성을 제공할 예정입니다.
      </p>
      <div className="mb-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm leading-relaxed">
        <strong>베타 이용 안내</strong>
        <p className="mt-1">아래 플랜은 베타 종료 후 제공할 예정인 월간 구독 상품입니다. 현재는 결제와 자동 갱신을 이용할 수 없습니다.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {SUBSCRIPTION_PLANS.map((plan) => (
          <Card key={plan.id}>
            <CardHeader><CardTitle className="text-base">{plan.name}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="text-2xl font-semibold">₩{plan.amount.toLocaleString()} <span className="text-sm font-normal text-[var(--muted)]">/ 월</span></p>
              <p className="text-sm text-[var(--muted)]">AI 기능 {plan.uses}회</p>
              <Button disabled className="w-full">베타 기간 결제 불가</Button>
            </CardContent>
          </Card>
        ))}
      </div>
      <Link className="mt-6 inline-block text-sm text-[var(--accent)] underline" href="/workshop">작업실로 돌아가기</Link>
    </main>
  );
}
