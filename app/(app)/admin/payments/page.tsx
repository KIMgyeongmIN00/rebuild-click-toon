import { notFound } from "next/navigation";
import { isAdmin } from "@/lib/auth/admin";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { RefundButton } from "./refund-button";

export const dynamic = "force-dynamic";

type Quote = { refund: number; remaining: number; used: number; credits: number; withinWithdrawal: boolean };

/** 운영자 결제 관리: recent PayApp orders and refunds by the refund policy. No e-mail addresses. */
export default async function AdminPaymentsPage() {
  const user = await getSessionUser();
  if (!isAdmin(user)) notFound();
  const sb = serverSupabase();
  const { data: orders, error } = await sb.from("payment_orders")
    .select("order_id,user_id,pack_id,amount,credits,status,method,approved_at,fail_code,fail_message,created_at")
    .eq("provider", "payapp").order("created_at", { ascending: false }).limit(100);
  const quotes = new Map<string, Quote>();
  for (const order of (orders ?? []).filter((row) => row.status === "paid")) {
    const { data } = await sb.rpc("payapp_refund_quote", { p_order_id: order.order_id });
    if (data) quotes.set(order.order_id, data as Quote);
  }
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">결제 관리 (페이앱)</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">최근 100건. 환불 금액은 환불 정책 기준(7일 이내 미사용 전액, 그 외 결제 금액 × 남은 크레딧 ÷ 지급 크레딧)으로 계산돼요. 환불하면 페이앱 취소 통보 후 플랜과 남은 크레딧이 회수돼요. 실패 · 자동 환불 필요(PLAN_ALREADY_ACTIVE)는 전액 환불 대상이에요.</p>
      </div>
      {error ? <p role="alert">결제 내역을 불러오지 못했어요.</p> : (
        <div className="overflow-x-auto rounded-2xl border border-[var(--border)]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[var(--surface-2)] text-xs text-[var(--muted)]">
              <tr><th className="p-3">주문</th><th className="p-3">회원</th><th className="p-3">플랜</th><th className="p-3">금액</th><th className="p-3">상태</th><th className="p-3">결제 시각</th><th className="p-3">환불</th></tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {(orders ?? []).map((order) => {
                const quote = quotes.get(order.order_id);
                const refundable = order.status === "paid" || (order.status === "failed" && order.fail_code === "PLAN_ALREADY_ACTIVE");
                return (
                  <tr key={order.order_id}>
                    <td className="p-3 font-mono text-xs">{order.order_id}</td>
                    <td className="p-3 font-mono text-xs">{order.user_id.slice(0, 8)}</td>
                    <td className="p-3">{order.pack_id}</td>
                    <td className="p-3 tabular-nums">{order.amount.toLocaleString("ko-KR")}원</td>
                    <td className="p-3">{order.status}{order.fail_code ? ` · ${order.fail_code}` : ""}{order.fail_message ? <span className="block text-xs text-[var(--muted)]">{order.fail_message}</span> : null}</td>
                    <td className="p-3 text-xs">{order.approved_at ? new Date(order.approved_at).toLocaleString("ko-KR") : "—"}</td>
                    <td className="p-3">
                      {refundable ? <RefundButton orderId={order.order_id} amount={order.amount}
                        suggested={order.status === "paid" ? quote?.refund ?? 0 : order.amount}
                        detail={quote ? `남은 ${quote.remaining}/${quote.credits} · ${quote.withinWithdrawal ? "7일 이내" : "7일 지남"}` : "전액"} /> : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
