"use client";

import { useEffect, useRef, useState } from "react";
import { useDialogFocus } from "@/lib/ui/use-dialog-focus";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/ui/toast";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import { Button } from "@/components/ui/button";
import type { PlanOffer } from "@/lib/payments/monthly-plans";
import { FRIENDLY, serverMessage } from "@/lib/ui/friendly-error";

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
 * parameters (price from its own catalog); this opens PayApp's payment page in a
 * popup window over the service (easy-pay methods such as Naver Pay do not work
 * inside a frame). The order is completed only by PayApp's feedback call, so the
 * dialog watches the order and moves to /charge/success once it settles. When
 * PayApp's return lands in the popup, /charge/success hands over to this window
 * and closes the popup. If the popup is blocked, checkout opens in this tab.
 */
const POPUP = "clicktoon-payapp";
type Started = { orderId: string; script: string; params: Record<string, string> };

function openPopup(): Window | null {
  const width = 480, height = 760;
  const left = Math.max(0, window.screenX + (window.outerWidth - width) / 2);
  const top = Math.max(0, window.screenY + (window.outerHeight - height) / 2);
  return window.open("about:blank", POPUP, `popup=yes,width=${width},height=${height},left=${Math.round(left)},top=${Math.round(top)}`);
}

export function PayAppButton({ plan, signedIn, priceNote }: { plan: PlanOffer; signedIn: boolean; priceNote: string }) {
  const router = useRouter();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [started, setStarted] = useState<Started | null>(null);
  const [popupClosed, setPopupClosed] = useState(false);
  const popup = useRef<Window | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useDialogFocus(dialog, open);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy && !started) close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // While the payment window is open, watch the order; PayApp's feedback call settles it.
  // Paused while the order is being replaced: its cancellation is not a failed payment.
  const orderId = busy ? undefined : started?.orderId;
  useEffect(() => {
    if (!orderId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      setPopupClosed(Boolean(popup.current?.closed));
      const response = await fetch(`/api/payments/payapp/orders/${orderId}`, { cache: "no-store" }).catch(() => null);
      if (stopped) return;
      const status = response?.ok ? (await response.json()).order?.status : null;
      if (status && status !== "pending") {
        if (popup.current && !popup.current.closed) popup.current.close();
        router.push(`/charge/success?order=${orderId}`);
        return;
      }
      timer = setTimeout(() => void poll(), 2000);
    }
    timer = setTimeout(() => void poll(), 2000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [orderId, router]);

  function close() {
    if (busy) return;
    if (popup.current && !popup.current.closed) popup.current.close();
    popup.current = null;
    setStarted(null);
    setPopupClosed(false);
    setOpen(false);
  }

  async function submit(order: Started, target: string) {
    const sdk = await loadScript(order.script);
    sdk.setDefault("userid", order.params.userid).setDefault("shopname", order.params.shopname);
    for (const [key, value] of Object.entries(order.params)) {
      if (key !== "userid" && key !== "shopname") sdk.setParam(key, value);
    }
    sdk.setTarget?.(target);
    if (sdk.call) sdk.call(); else sdk.payrequest?.();
  }

  /** Opens the payment window. With `replaces`, the server cancels that order's request first and makes a new order. */
  async function pay(replaces?: string) {
    if (!agreed) return;
    // The window must open inside the click, before any await, or it is blocked.
    popup.current = openPopup();
    setBusy(true);
    try {
      const response = await fetch("/api/payments/payapp/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ planId: plan.id, version: plan.version, agreed: true, ...(replaces ? { replaces } : {}) }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        popup.current?.close();
        toast.error(serverMessage(response.status, body, FRIENDLY.paymentStart));
        // The old order may be paid (keep watching it) or already closed (back to the confirmation).
        if (replaces && response.status === 409 && body.code !== "PREVIOUS_PAYMENT") setStarted(null);
        setBusy(false);
        return;
      }
      const order: Started = { orderId: body.orderId, script: body.script, params: body.params };
      if (!popup.current || popup.current.closed) { await submit(order, "_self"); return; }
      setStarted(order);
      setPopupClosed(false);
      setBusy(false);
      await submit(order, POPUP);
      popup.current.focus();
    } catch {
      popup.current?.close();
      toast.error(FRIENDLY.paymentPopup);
      setBusy(false);
    }
  }

  const price = t("{0}원", plan.price.toLocaleString(t.tag));
  return <>
    <Button className="w-full" onClick={() => { if (!signedIn) { router.push("/login?next=/pricing"); return; } setAgreed(false); setOpen(true); }}>{t("결제하기")}</Button>
    {open && (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--backdrop)] sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget && !started) close(); }}>
        {started ? (
          <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="pay-waiting-title" className="w-full max-w-sm rounded-t-xl bg-[var(--background)] p-6 text-center shadow-xl sm:rounded-xl">
            <h2 id="pay-waiting-title" className="text-lg font-semibold">{t("결제창에서 결제를 진행해 주세요")}</h2>
            <p className="mt-2 text-sm text-[var(--muted)]">{t("{0} 1개월 이용권", plan.name)} · {price}</p>
            <p className="mt-3 text-xs leading-relaxed text-[var(--muted)]" aria-live="polite">
              {popupClosed ? t("결제창이 닫혔어요. 결제를 마쳤다면 확인되는 대로 이 화면이 넘어가요.") : t("결제가 끝나면 이 화면이 자동으로 넘어가요.")}
            </p>
            <div className="mt-5 flex gap-2">
              <Button variant="secondary" className="flex-1" disabled={busy} onClick={close}>{t("닫기")}</Button>
              <Button className="flex-1" disabled={busy} onClick={() => { if (popup.current && !popup.current.closed) popup.current.focus(); else void pay(started.orderId); }}>{busy ? t("결제창 여는 중…") : popupClosed ? t("결제창 다시 열기") : t("결제창 보기")}</Button>
            </div>
          </div>
        ) : (
        <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="pay-confirm-title" className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-xl bg-[var(--background)] p-6 shadow-xl sm:rounded-xl">
          <h2 id="pay-confirm-title" className="text-lg font-semibold">{t("결제 전 확인")}</h2>
          {/* 전자상거래법 제13조 거래조건, 제17조제6항 청약철회 제한 사전 고지 */}
          <dl className="mt-4 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] text-sm">
            {[
              [t("상품"), t("클릭툰 {0} 1개월 이용권", plan.name)],
              [t("결제 금액"), t("{0} (부가세 포함, 1회 결제)", price)],
              [t("제공 내용"), t("크레딧 {0}개 ({1})", plan.credits.toLocaleString(t.tag), t(priceNote))],
              [t("이용 기간"), t("결제가 확인된 때부터 1개월. 자동으로 갱신되거나 다시 결제되지 않아요.")],
              [t("크레딧 소멸"), t("이용 기간이 끝나면 남은 유료 크레딧은 사라져요.")],
              [t("재구매"), t("이용 기간 중에는 다른 플랜을 살 수 없어요.")],
            ].map(([term, detail]) => (
              <div key={term} className="flex gap-3 px-4 py-3"><dt className="w-20 shrink-0 text-[var(--muted)]">{term}</dt><dd>{detail}</dd></div>
            ))}
          </dl>
          <div className="mt-4 space-y-1 rounded-lg bg-[var(--surface-2)] p-4 text-xs leading-relaxed text-[var(--muted)]">
            <p className="font-semibold text-[var(--foreground)]">{t("청약철회 · 환불")}</p>
            <p>{t("· 결제일부터 7일 이내이고 크레딧을 쓰지 않았다면 전액 환불돼요.")}</p>
            <p>{t("· 일부 썼다면 남은 크레딧 비율만큼 환불돼요 (결제 금액 × 남은 크레딧 ÷ 지급 크레딧).")}</p>
            <p>{t("· 생성이 완료되어 쓴 크레딧은 디지털 콘텐츠 제공이 시작된 것이라 청약철회가 제한돼요. 서비스 오류로 실패한 생성은 크레딧이 자동으로 돌아와요.")}</p>
            <p>{rich(t("· 환불되면 플랜과 남은 크레딧은 회수돼요. 자세한 내용은 {0}을 확인해 주세요."), <Link key="refund" href="/policy/refund" target="_blank" className="underline">{t("환불 정책")}</Link>)}</p>
          </div>
          <label className="mt-4 flex items-start gap-2 text-sm">
            <input type="checkbox" className=" h-4 w-4 accent-[var(--accent)]" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            <span>{rich(t("위 내용과 {0}, {1}, {2}을 확인했으며 결제에 동의합니다. (필수)"), <Link key="terms" href="/policy/terms" target="_blank" className="underline">{t("이용약관")}</Link>, <Link key="refund" href="/policy/refund" target="_blank" className="underline">{t("환불 정책")}</Link>, <Link key="privacy" href="/policy/privacy" target="_blank" className="underline">{t("개인정보 처리방침")}</Link>)}</span>
          </label>
          <p className="mt-2 text-[11px] text-[var(--muted)]">{t("결제는 전자결제대행사 페이앱((주)유디아이디)의 결제창에서 진행돼요.")}</p>
          <div className="mt-5 flex gap-2">
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={close}>{t("닫기")}</Button>
            <Button className="flex-1" disabled={!agreed || busy} onClick={() => void pay()}>{busy ? t("결제창 여는 중…") : t("{0} 결제하기", price)}</Button>
          </div>
        </div>
        )}
      </div>
    )}
  </>;
}
