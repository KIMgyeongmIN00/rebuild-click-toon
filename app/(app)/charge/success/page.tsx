"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, RefreshCw } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { PLANS } from "@/lib/payments/monthly-plans";
import { queryKeys } from "@/lib/data/queries";
import { useT } from "@/lib/i18n/client";

type Order = { order_id: string; pack_id: string; amount: number; credits: number; status: "pending" | "paid" | "failed" | "canceled"; method: string | null; approved_at: string | null };

export default function ChargeSuccessPage() {
  return <Suspense fallback={null}><Waiting /></Suspense>;
}

/**
 * Where PayApp sends the buyer back. The order is completed only by PayApp's
 * server-to-server feedback call, so this page just watches the order for up to
 * two minutes (a virtual account can stay pending much longer).
 */
function Waiting() {
  const t = useT();
  const orderId = useSearchParams().get("order") ?? "";
  const client = useQueryClient();
  const [order, setOrder] = useState<Order | null>(null);
  const [missing, setMissing] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  // PayApp returns here inside its popup (or, from older builds, a frame): hand the page to
  // the service window and close the popup.
  const [framed] = useState(() => {
    if (typeof window === "undefined") return false;
    if (window.self !== window.top) return true;
    try { return Boolean(window.opener && window.opener.location.origin === window.location.origin); } catch { return false; }
  });
  useEffect(() => {
    if (!framed) return;
    if (window.self !== window.top) { window.top!.location.replace(window.location.href); return; }
    window.opener!.location.replace(window.location.href);
    window.close();
  }, [framed]);

  useEffect(() => {
    if (framed) return;
    if (!/^pa_[0-9a-f]{32}$/.test(orderId)) { setMissing(true); return; }
    let stopped = false;
    const started = Date.now();
    async function poll() {
      const response = await fetch(`/api/payments/payapp/orders/${orderId}`, { cache: "no-store" }).catch(() => null);
      if (stopped) return;
      if (response?.status === 404 || response?.status === 401) { setMissing(true); return; }
      const next: Order | null = response?.ok ? (await response.json()).order : null;
      if (next) setOrder(next);
      if (next && next.status !== "pending") {
        if (next.status === "paid") void client.invalidateQueries({ queryKey: queryKeys.quota });
        return;
      }
      if (Date.now() - started > 120_000) { setTimedOut(true); return; }
      setTimeout(() => void poll(), 2000);
    }
    void poll();
    return () => { stopped = true; };
  }, [orderId, client, framed]);

  const plan = order ? PLANS.find((item) => item.id === order.pack_id) : null;
  const status = missing ? "missing" : order?.status === "paid" ? "paid" : order && order.status !== "pending" ? "failed" : timedOut ? "late" : "waiting";

  if (framed) return null;
  return (
    <main className="mx-auto flex w-full max-w-md flex-col items-start gap-4 px-6 py-16 text-left">
      {status === "paid" ? <CircleCheck size={40} className="text-[var(--accent)]" /> : status === "waiting" ? <RefreshCw size={36} className="animate-spin text-[var(--muted)]" /> : <CircleAlert size={40} className="text-[var(--danger)]" />}
      <h1 className="text-xl font-semibold">
        {status === "paid" ? t("결제가 완료됐어요") : status === "waiting" ? t("결제를 확인하고 있어요") : status === "late" ? t("결제 확인이 늦어지고 있어요") : status === "missing" ? t("주문을 찾지 못했어요") : t("결제가 완료되지 않았어요")}
      </h1>
      <p className="text-sm text-[var(--muted)]">
        {status === "paid" && plan ? t("{0} 플랜이 적용되고 {1} 크레딧이 지급됐어요. 1개월 동안 이용할 수 있어요.", plan.name, order!.credits.toLocaleString(t.tag))
          : status === "waiting" ? t("페이앱에서 결제 결과를 받는 중이에요. 이 화면을 닫아도 결제가 확인되면 플랜이 적용돼요.")
          : status === "late" ? t("가상계좌는 입금 후에 적용돼요. 카드 결제였다면 잠시 뒤 마이페이지의 결제 내역을 확인해 주세요.")
          : status === "missing" ? t("로그인한 계정의 주문인지 확인해 주세요.")
          : t("결제가 취소됐거나 실패했어요. 다시 시도해 주세요.")}
      </p>
      {order && <p className="text-xs text-[var(--muted)]">{t("주문번호 {0}", order.order_id)} · {t("{0}원", order.amount.toLocaleString(t.tag))}</p>}
      <div className="flex gap-2">
        <ButtonLink href="/workshop">{t("작업실로 가기")}</ButtonLink>
        <ButtonLink href="/me?tab=payments" variant="secondary">{t("결제 내역")}</ButtonLink>
      </div>
    </main>
  );
}
