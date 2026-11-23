"use client";

import { useQuery } from "@tanstack/react-query";
import { Receipt } from "lucide-react";
import { paymentsQuery, type PaymentOrder } from "@/lib/data/queries";
import { CREDIT_PACK } from "@/lib/payments/packs";
import { formatCredits, formatDateTime, formatWon } from "./format";

const STATUS: Record<PaymentOrder["status"], { label: string; tone: string }> = {
  paid: { label: "결제 완료", tone: "bg-[var(--accent)]/10 text-[var(--accent)]" },
  pending: { label: "진행 중", tone: "bg-[var(--surface-2)] text-[var(--muted)]" },
  failed: { label: "실패", tone: "bg-[var(--danger)]/10 text-[var(--danger)]" },
  canceled: { label: "취소", tone: "bg-[var(--surface-2)] text-[var(--muted)]" },
};
const packName = (id: string) => id === CREDIT_PACK.id ? CREDIT_PACK.orderName : id;

/** S26 결제 내역 · 영수증 탭. */
export function PaymentsPanel() {
  const payments = useQuery(paymentsQuery);
  const items = payments.data ?? [];
  return (
    <div className="space-y-2">
      {payments.isPending ? <p className="text-sm text-[var(--muted)]">불러오는 중이에요…</p>
        : payments.isError ? <p className="text-sm text-[var(--muted)]">결제 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>
        : items.length === 0 ? <p className="rounded-2xl bg-[var(--surface)] p-6 text-center text-sm text-[var(--muted)]">아직 결제 내역이 없어요.</p>
        : (
          <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)]">
            {items.map((order) => (
              <li key={order.order_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{packName(order.pack_id)}</p>
                  <p className="text-xs text-[var(--muted)]">
                    {formatDateTime(order.approved_at ?? order.created_at)} · {formatWon(order.amount)} · {formatCredits(order.credits)}{order.method ? ` · ${order.method}` : ""}
                  </p>
                  {order.status === "failed" && order.fail_message && <p className="text-xs text-[var(--danger)]">{order.fail_message}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS[order.status].tone}`}>{STATUS[order.status].label}</span>
                  <button type="button" disabled title="영수증은 결제 시스템과 함께 열려요" className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--muted)] disabled:opacity-50"><Receipt size={13} aria-hidden="true" /> 영수증</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      <p className="text-xs text-[var(--muted)]">영수증 발급은 월 구독 결제와 함께 열려요.</p>
    </div>
  );
}
