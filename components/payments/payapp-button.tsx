"use client";

import { useEffect, useRef, useState } from "react";
import { useDialogFocus } from "@/lib/ui/use-dialog-focus";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

type PayAppSdk = {
  setDefault: (key: string, value: string) => PayAppSdk;
  setParam: (key: string, value: string) => PayAppSdk;
  setTarget?: (target: string) => PayAppSdk;
  call?: () => void;
  payrequest?: () => void;
};
declare global { interface Window { PayApp?: PayAppSdk } }

function loadScript(src: string): Promise<PayAppSdk> {
  if (window.PayApp) return Promise.resolve(window.PayApp);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => window.PayApp ? resolve(window.PayApp) : reject(new Error("PayApp not loaded"));
    script.onerror = () => reject(new Error("PayApp script failed"));
    document.head.appendChild(script);
  });
}

/**
 * Buys a one-month plan pass with PayApp. The server creates the order and the
 * parameters (price from its own catalog); this only opens PayApp's payment page
 * in the same tab, which returns to /charge/success when the buyer is done.
 */
type Plan = { id: string; name: string; price: number; credits: number };

export function PayAppButton({ plan, signedIn }: { plan: Plan; signedIn: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  useDialogFocus(dialog, open);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy]);

  async function pay() {
    if (!agreed) return;
    setBusy(true);
    try {
      const response = await fetch("/api/payments/payapp/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ planId: plan.id, agreed: true }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { toast.error(body.error ?? "결제를 시작하지 못했어요."); setBusy(false); return; }
      const sdk = await loadScript(body.script);
      sdk.setDefault("userid", body.params.userid).setDefault("shopname", body.params.shopname);
      for (const [key, value] of Object.entries(body.params as Record<string, string>)) {
        if (key !== "userid" && key !== "shopname") sdk.setParam(key, value);
      }
      sdk.setTarget?.("_self");
      if (sdk.call) sdk.call(); else sdk.payrequest?.();
    } catch {
      toast.error("결제창을 열지 못했어요. 잠시 후 다시 시도해 주세요.");
      setBusy(false);
    }
  }

  const price = plan.price.toLocaleString("ko-KR");
  return <>
    <Button className="w-full" onClick={() => { if (!signedIn) { router.push("/login?next=/charge"); return; } setAgreed(false); setOpen(true); }}>결제하기</Button>
    {open && (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setOpen(false); }}>
        <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="pay-confirm-title" className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-[var(--background)] p-6 shadow-xl sm:rounded-2xl">
          <h2 id="pay-confirm-title" className="text-lg font-semibold">결제 전 확인</h2>
          {/* 전자상거래법 제13조 거래조건, 제17조제6항 청약철회 제한 사전 고지 */}
          <dl className="mt-4 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] text-sm">
            {[
              ["상품", `클릭툰 ${plan.name} 1개월 이용권`],
              ["결제 금액", `${price}원 (부가세 포함, 1회 결제)`],
              ["제공 내용", `AI 이미지 생성 크레딧 ${plan.credits.toLocaleString("ko-KR")}개 (생성 1회 1크레딧)`],
              ["이용 기간", "결제가 확인된 때부터 1개월. 자동으로 갱신되거나 다시 결제되지 않아요."],
              ["크레딧 소멸", "이용 기간이 끝나면 남은 유료 크레딧은 사라져요."],
              ["재구매", "이용 기간 중에는 다른 플랜을 살 수 없어요."],
            ].map(([term, detail]) => (
              <div key={term} className="flex gap-3 px-4 py-2.5"><dt className="w-20 shrink-0 text-[var(--muted)]">{term}</dt><dd>{detail}</dd></div>
            ))}
          </dl>
          <div className="mt-4 space-y-1.5 rounded-xl bg-[var(--surface-2)] p-4 text-xs leading-relaxed text-[var(--muted)]">
            <p className="font-semibold text-[var(--foreground)]">청약철회 · 환불</p>
            <p>· 결제일부터 7일 이내이고 크레딧을 쓰지 않았다면 전액 환불돼요.</p>
            <p>· 일부 썼다면 남은 크레딧 비율만큼 환불돼요 (결제 금액 × 남은 크레딧 ÷ 지급 크레딧).</p>
            <p>· 생성이 완료되어 쓴 크레딧은 디지털 콘텐츠 제공이 시작된 것이라 청약철회가 제한돼요. 서비스 오류로 실패한 생성은 크레딧이 자동으로 돌아와요.</p>
            <p>· 환불되면 플랜과 남은 크레딧은 회수돼요. 자세한 내용은 <Link href="/policy/refund" target="_blank" className="underline">환불 정책</Link>을 확인해 주세요.</p>
          </div>
          <label className="mt-4 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            <span>위 내용과 <Link href="/policy/terms" target="_blank" className="underline">이용약관</Link>, <Link href="/policy/refund" target="_blank" className="underline">환불 정책</Link>, <Link href="/policy/privacy" target="_blank" className="underline">개인정보 처리방침</Link>을 확인했으며 결제에 동의합니다. (필수)</span>
          </label>
          <p className="mt-2 text-[11px] text-[var(--muted)]">결제는 전자결제대행사 페이앱((주)유디아이디)의 결제창에서 진행돼요.</p>
          <div className="mt-5 flex gap-2">
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => setOpen(false)}>닫기</Button>
            <Button className="flex-1" disabled={!agreed || busy} onClick={() => void pay()}>{busy ? "결제창 여는 중…" : `${price}원 결제하기`}</Button>
          </div>
        </div>
      </div>
    )}
  </>;
}
