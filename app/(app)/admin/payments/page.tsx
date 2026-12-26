import { notFound } from "next/navigation";
import { isAdmin } from "@/lib/auth/admin";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { Fragment } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { RefundButton } from "./refund-button";

export const dynamic = "force-dynamic";

type Order = { order_id: string; user_id: string | null; former_user_id: string | null; pack_id: string; amount: number; credits: number; status: string;
  method: string | null; payment_key: string | null; approved_at: string | null; fail_code: string | null; fail_message: string | null; created_at: string };
type Quote = { refund: number; remaining: number; used: number; credits: number; withinWithdrawal: boolean };

type Notice = { mulNo: string; origMulNo: string | null; state: string; price: number; outcome: string; times: number; at: string };
type Detail = { member: string | null; withdrawnAt: string | null; nickname: string | null; granted: number; used: number; notices: Notice[] };
const STATE_LABEL: Record<string, string> = { "1": "결제 전 확인", "4": "결제 완료", "10": "입금 대기", "8": "요청 취소", "32": "요청 취소", "9": "승인 취소", "64": "승인 취소", "70": "부분 취소", "71": "부분 취소", admin_refund: "관리자 환불" };

/** 운영자 결제 관리: recent PayApp orders, a search for one inquiry, and refunds. No e-mail addresses. */
export default async function AdminPaymentsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const user = await getSessionUser();
  if (!isAdmin(user)) notFound();
  const sb = serverSupabase();
  const { q } = await searchParams;
  const query = (typeof q === "string" ? q : "").trim().slice(0, 100);
  const columns = "order_id,user_id,former_user_id,pack_id,amount,credits,status,method,payment_key,approved_at,fail_code,fail_message,created_at";
  const { data, error } = query
    ? await sb.rpc("find_payapp_orders", { p_query: query }).select(columns)
    : await sb.from("payment_orders").select(columns).eq("provider", "payapp").order("created_at", { ascending: false }).limit(100);
  const orders = (data ?? []) as Order[];
  const details = new Map<string, Detail>();
  if (query) await Promise.all(orders.map(async (order) => {
    const { data: detail } = await sb.rpc("payapp_order_detail", { p_order_id: order.order_id });
    if (detail) details.set(order.order_id, detail as Detail);
  }));
  const quotes = new Map<string, Quote>();
  for (const order of orders.filter((row) => row.status === "paid")) {
    const { data } = await sb.rpc("payapp_refund_quote", { p_order_id: order.order_id });
    if (data) quotes.set(order.order_id, data as Quote);
  }
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">결제 관리 (페이앱)</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">최근 100건. 환불 금액은 환불 정책 기준(7일 이내 미사용 전액, 그 외 결제 금액 × 남은 크레딧 ÷ 지급 크레딧)으로 계산돼요. 환불하면 페이앱 취소 통보 후 플랜과 남은 크레딧이 회수돼요. 실패 · 자동 환불 필요(PLAN_ALREADY_ACTIVE)는 전액 환불 대상이에요. 탈퇴 뒤 결제된 주문(ACCOUNT_DELETED)은 확인한 뒤 금액을 직접 정해 주세요.</p>
      </div>
      <form className="flex flex-wrap items-end gap-2" role="search">
        <label className="min-w-0 flex-1 text-xs">주문번호 · 거래번호 · 회원 ID · 닉네임
          <input name="q" defaultValue={query} maxLength={100} placeholder="정확히 일치하는 값" className="mt-1 block w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
        </label>
        <Button type="submit" variant="secondary">찾기</Button>
        {query && <Link href="/admin/payments" className="py-2 text-xs underline">전체 보기</Link>}
      </form>
      {query && !error && <p className="text-sm" role="status">찾은 주문 {orders.length}건</p>}
      {error ? <p role="alert">결제 내역을 불러오지 못했어요.</p> : (
        <div className="overflow-x-auto rounded-2xl border border-[var(--border)]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[var(--surface-2)] text-xs text-[var(--muted)]">
              <tr><th className="p-3">주문</th><th className="p-3">회원</th><th className="p-3">플랜</th><th className="p-3">금액</th><th className="p-3">상태</th><th className="p-3">결제 시각</th><th className="p-3">환불</th></tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {orders.map((order) => {
                const quote = quotes.get(order.order_id);
                const refundable = order.status === "paid" || (order.status === "failed" && ["PLAN_ALREADY_ACTIVE", "ACCOUNT_DELETED"].includes(order.fail_code ?? ""));
                const detail = details.get(order.order_id);
                return (<Fragment key={order.order_id}>
                  <tr>
                    <td className="p-3 font-mono text-xs">{order.order_id}</td>
                    <td className="p-3 font-mono text-xs">{order.user_id?.slice(0, 8) ?? `탈퇴${order.former_user_id ? ` · ${order.former_user_id.slice(0, 8)}` : ""}`}</td>
                    <td className="p-3">{order.pack_id}</td>
                    <td className="p-3 tabular-nums">{order.amount.toLocaleString("ko-KR")}원</td>
                    <td className="p-3">{order.status}{order.fail_code ? ` · ${order.fail_code}` : ""}{order.fail_message ? <span className="block text-xs text-[var(--muted)]">{order.fail_message}</span> : null}</td>
                    <td className="p-3 text-xs">{order.approved_at ? new Date(order.approved_at).toLocaleString("ko-KR") : "—"}</td>
                    <td className="p-3">
                      {refundable ? <RefundButton orderId={order.order_id} amount={order.amount}
                        suggested={order.status === "paid" ? quote?.refund ?? 0 : order.fail_code === "ACCOUNT_DELETED" ? 0 : order.amount}
                        detail={quote ? `남은 ${quote.remaining}/${quote.credits} · ${quote.withinWithdrawal ? "7일 이내" : "7일 지남"}` : order.fail_code === "ACCOUNT_DELETED" ? "탈퇴 뒤 결제" : "전액"} /> : "—"}
                    </td>
                  </tr>
                  {detail && <tr className="bg-[var(--surface-2)]">
                    <td colSpan={7} className="space-y-2 p-3 text-xs">
                      <p className="break-all">회원 ID {detail.member ?? "없음"} · 닉네임 {detail.nickname ?? "없음"}{detail.withdrawnAt ? ` · ${new Date(detail.withdrawnAt).toLocaleString("ko-KR")} 탈퇴` : ""} · 거래번호 {order.payment_key ?? "없음"}</p>
                      <p>지급 {detail.granted.toLocaleString("ko-KR")} · 사용 {detail.used.toLocaleString("ko-KR")} 크레딧</p>
                      {detail.notices.length > 0 ? <ul className="space-y-1">
                        {detail.notices.map((notice) => <li key={`${notice.mulNo}-${notice.state}-${notice.price}`} className="break-all">
                          {new Date(notice.at).toLocaleString("ko-KR")} · {STATE_LABEL[notice.state] ?? notice.state} · {notice.price.toLocaleString("ko-KR")}원 · 거래 {notice.mulNo}{notice.origMulNo ? ` (원거래 ${notice.origMulNo})` : ""} · {notice.outcome}{notice.times > 1 ? ` · ${notice.times}회` : ""}
                        </li>)}
                      </ul> : <p className="text-[var(--muted)]">저장된 통지가 없어요.</p>}
                    </td>
                  </tr>}
                </Fragment>);
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
