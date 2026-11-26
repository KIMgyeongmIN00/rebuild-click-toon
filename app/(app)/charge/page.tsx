import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PLANS } from "@/lib/payments/monthly-plans";

export default function ChargePage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-8">
      <h1 className="mb-2 text-xl font-semibold">구독 플랜</h1>
      <p className="mb-6 text-sm text-[var(--muted)]">
        아직 결제를 받지 않습니다. 지금은 무료 플랜으로 최대 10크레딧(생성 10회)을 쓸 수 있고, 쓴 크레딧은 24시간 뒤 1개씩 다시 채워집니다.
      </p>
      <div className="mb-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm leading-relaxed">
        <strong>이용 안내</strong>
        <p className="mt-1">아래 플랜은 정기결제가 연결되면 제공할 월간 구독 상품입니다. 결제가 완료되어야만 플랜이 적용되며, 현재는 결제와 자동 갱신을 이용할 수 없습니다.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {PLANS.map((plan) => (
          <Card key={plan.id}>
            <CardHeader><CardTitle className="text-base">{plan.name}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="text-2xl font-semibold">₩{plan.price.toLocaleString()} <span className="text-sm font-normal text-[var(--muted)]">/ 월</span></p>
              <p className="text-sm text-[var(--muted)]">매달 {plan.credits.toLocaleString("ko-KR")} 크레딧</p>
              <Button disabled className="w-full">결제 준비 중</Button>
            </CardContent>
          </Card>
        ))}
      </div>
      <Link className="mt-6 inline-block text-sm text-[var(--accent)] underline" href="/workshop">작업실로 돌아가기</Link>
    </main>
  );
}
