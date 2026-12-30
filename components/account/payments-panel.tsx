"use client";

import { useT } from "@/lib/i18n/client";
import { useQuery } from "@tanstack/react-query";
import { Receipt } from "lucide-react";
import { paymentsQuery, type PaymentOrder } from "@/lib/data/queries";
import { PLANS } from "@/lib/payments/monthly-plans";
import { formatCredits, formatDateTime, formatWon } from "./format";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

const STATUS: Record<PaymentOrder["status"], { label: string; tone: string }> = {
  paid: { label: "결제 완료", tone: "bg-[var(--accent)]/10 text-[var(--accent)]" },
  pending: { label: "진행 중", tone: "bg-[var(--surface-2)] text-[var(--muted)]" },
  failed: { label: "실패", tone: "bg-[var(--danger)]/10 text-[var(--danger)]" },
  canceled: { label: "취소", tone: "bg-[var(--surface-2)] text-[var(--muted)]" },
};
// Older orders keep their pack id (e.g. the "test-100" credit pack of the Toss test); show a name where known.
const PACK_NAMES: Record<string, string> = { "test-100": "클릭툰 크레딧 100", ...Object.fromEntries(PLANS.map((plan) => [plan.id, `${plan.name} 1개월 이용권`])) };
const packName = (id: string) => PACK_NAMES[id] ?? id;

/** S26 결제 내역 · 영수증 탭. */
export function PaymentsPanel() {
  const t = useT();
  const payments = useQuery(paymentsQuery);
  const items = payments.data ?? [];
  return (
    <div className="space-y-2">
      {payments.isPending ? <p className="text-sm text-[var(--muted)]">{t("불러오는 중이에요…")}</p>
        : payments.isError ? <p className="text-sm text-[var(--muted)]">{t("결제 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.")}</p>
        : items.length === 0 ? <EmptyState>{t("아직 결제 내역이 없어요.")}</EmptyState>
        : (
          <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)]">
            {items.map((order) => (
              <li key={order.order_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{t(packName(order.pack_id))}</p>
                  <p className="text-xs text-[var(--muted)]">
                    {formatDateTime(t, order.approved_at ?? order.created_at)} · {formatWon(t, order.amount)} · {formatCredits(t, order.credits)}{order.method ? ` · ${order.method}` : ""}
                  </p>
                  {order.status === "failed" && order.fail_message && <p className="text-xs text-[var(--danger)]">{order.fail_message}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <span className={`rounded px-2 py-1 text-xs ${STATUS[order.status].tone}`}>{t(STATUS[order.status].label)}</span>
                  <span title={t("영수증은 결제 시스템과 함께 열려요")}><Button variant="ghost" size="sm" type="button" disabled className="gap-1 px-2 text-[var(--muted)]"><Receipt size={13} aria-hidden="true" /> {t("영수증")}</Button></span>
                </div>
              </li>
            ))}
          </ul>
        )}
      <p className="text-xs text-[var(--muted)]">{t("영수증 발급은 월 구독 결제와 함께 열려요.")}</p>
    </div>
  );
}
