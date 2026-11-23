"use client";

import Link from "next/link";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Coins, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ledgerQuery, quotaQuery, walletQuery, type LedgerEntry } from "@/lib/data/queries";
import { formatCredits, formatDateTime } from "./format";

const REASONS: Record<LedgerEntry["reason"], string> = { topup: "충전", generation: "이미지 생성", refund: "생성 실패 환불", adjust: "조정" };
/** Buckets of the planned subscription model (S26); spent earliest-expiry first. */
const BUCKETS = [
  { id: "subscription", label: "구독", note: "매달 갱신" },
  { id: "extra", label: "추가", note: "구매일로부터 12개월" },
  { id: "bonus", label: "체험 · 보상", note: "이벤트별 만료" },
];

/** S26 크레딧 관리: balance, per-bucket renewals and expiries, and the ledger. */
export function CreditsPanel({ onShowPlan }: { onShowPlan: () => void }) {
  const balance = useQuery(walletQuery);
  const quota = useQuery(quotaQuery).data;
  const ledger = useInfiniteQuery(ledgerQuery);
  const entries = ledger.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-xs text-[var(--muted)]"><Coins size={14} className="text-[var(--accent)]" aria-hidden="true" /> 보유 크레딧</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums">{balance.isPending ? "…" : (balance.data ?? 0).toLocaleString("ko-KR")}</p>
            {quota?.unlimited && <p className="mt-1 text-xs text-[var(--accent)]">베타 기간에는 생성에 크레딧이 차감되지 않아요.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/charge"><Button type="button" size="sm"><Plus size={14} /> 추가 크레딧</Button></Link>
            <Button type="button" size="sm" variant="secondary" onClick={onShowPlan}>플랜 보기</Button>
          </div>
        </div>
      </section>

      <section aria-labelledby="buckets-title" className="space-y-2">
        <h2 id="buckets-title" className="text-sm font-semibold">묶음별 잔액</h2>
        <div className="overflow-hidden rounded-2xl border border-[var(--border)]">
          <table className="w-full text-sm">
            <thead className="bg-[var(--surface-2)] text-left text-xs text-[var(--muted)]">
              <tr><th className="px-4 py-2 font-medium">묶음</th><th className="px-4 py-2 font-medium">잔액</th><th className="px-4 py-2 font-medium">갱신 · 만료</th></tr>
            </thead>
            <tbody>
              {BUCKETS.map((bucket) => (
                <tr key={bucket.id} className="border-t border-[var(--border)]">
                  <td className="px-4 py-3">{bucket.label}</td>
                  <td className="px-4 py-3 text-[var(--muted)]">—</td>
                  <td className="px-4 py-3 text-xs text-[var(--muted)]">{bucket.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-[var(--muted)]">월 구독이 열리면 묶음별 잔액과 갱신일 · 만료일이 여기 표시되고, 만료가 빠른 묶음부터 차감돼요.</p>
      </section>

      <section aria-labelledby="ledger-title" className="space-y-2">
        <h2 id="ledger-title" className="text-sm font-semibold">크레딧 사용 내역</h2>
        {ledger.isPending ? <p className="text-sm text-[var(--muted)]">불러오는 중이에요…</p>
          : ledger.isError ? <p className="text-sm text-[var(--muted)]">내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>
          : entries.length === 0 ? <p className="rounded-2xl bg-[var(--surface)] p-6 text-center text-sm text-[var(--muted)]">아직 크레딧 내역이 없어요.</p>
          : (
            <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)]">
              {entries.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <p>{REASONS[entry.reason] ?? entry.reason}</p>
                    <p className="text-xs text-[var(--muted)]">{formatDateTime(entry.created_at)}</p>
                  </div>
                  <span className={`shrink-0 font-semibold tabular-nums ${entry.delta > 0 ? "text-[var(--accent)]" : ""}`}>{entry.delta > 0 ? "+" : ""}{formatCredits(entry.delta)}</span>
                </li>
              ))}
            </ul>
          )}
        {ledger.hasNextPage && (
          <Button type="button" variant="secondary" size="sm" className="w-full" disabled={ledger.isFetchingNextPage} onClick={() => void ledger.fetchNextPage()}>
            {ledger.isFetchingNextPage ? "불러오는 중…" : "이전 내역 더 보기"}
          </Button>
        )}
      </section>
    </div>
  );
}
