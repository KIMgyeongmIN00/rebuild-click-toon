"use client";

import Link from "next/link";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Coins, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { returnHours } from "@/lib/quota";
import { ledgerQuery, quotaQuery, type LedgerEntry } from "@/lib/data/queries";
import { formatCredits, formatDateTime } from "./format";

const REASONS: Record<string, string> = { topup: "이용권 지급", generation: "이미지 생성", refund: "생성 실패 환불", adjust: "조정", free_refill: "무료 생성 충전(이전 방식)", expire: "이용 기간 종료로 소멸", revoke: "환불로 회수" };
/** Free rows count generations; paid rows count credits. */
const amount = (entry: LedgerEntry) => entry.bucket === "free" ? `${entry.delta > 0 ? "+" : ""}무료 생성 ${entry.delta}회` : `${entry.delta > 0 ? "+" : ""}${formatCredits(entry.delta)}`;
const refillTime = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** S26 크레딧 관리: balance, per-bucket renewals and expiries, and the ledger. */
export function CreditsPanel({ onShowPlan }: { onShowPlan: () => void }) {
  const quotaState = useQuery(quotaQuery);
  const quota = quotaState.data;
  const buckets = quota ? [
    { id: "free", label: "무료 생성", balance: `${quota.free}회`, note: quota.plan.dailyFreeCredits > 0
      ? (quota.freeRefillAt ? `다음 1회 회복 ${refillTime.format(new Date(quota.freeRefillAt))} · 쓴 만큼 ${returnHours(quota)}시간 뒤 1회씩, ${quota.plan.dailyFreeCredits}회까지` : `가득 찼어요 · 최대 ${quota.plan.dailyFreeCredits}회`)
      : "무료 플랜에서만 채워져요" },
    { id: "paid", label: "유료 크레딧 (이용권)", balance: formatCredits(quota.paid), note: quota.plan.periodEnd && quota.plan.kind === "paid" ? `${new Date(quota.plan.periodEnd).toLocaleDateString("ko-KR")}까지 · 이후 소멸` : "이용권 결제로 지급" },
  ] : [];
  const ledger = useInfiniteQuery(ledgerQuery);
  const entries = ledger.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="flex items-center gap-1 text-xs text-[var(--muted)]"><Coins size={14} className="text-[var(--accent)]" aria-hidden="true" /> 보유 크레딧</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums">{quotaState.isPending ? "…" : quota?.unlimited ? "무제한" : (quota?.paid ?? 0).toLocaleString("ko-KR")}</p>
            {quota && <p className="mt-1 text-xs text-[var(--muted)]">{quota.plan.name} 플랜 · {quota.unlimited ? "차감 없음" : `포즈 생성 ${quota.cost} · 컨셉아트 ${quota.conceptCost ?? 10}크레딧 · 무료 생성 ${quota.free}회 남음`}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/pricing"><Button type="button" size="sm"><Plus size={14} /> 이용권 보기</Button></Link>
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
              {buckets.map((bucket) => (
                <tr key={bucket.id} className="border-t border-[var(--border)]">
                  <td className="px-4 py-3">{bucket.label}</td>
                  <td className="px-4 py-3 tabular-nums">{bucket.balance}</td>
                  <td className="px-4 py-3 text-xs text-[var(--muted)]">{bucket.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-[var(--muted)]">크레딧은 유료 이용권에서만 쓰는 단위예요. 무료 생성이 남아 있으면 그것부터 쓰고, 실패한 생성은 쓴 만큼 돌려드려요. 무료 생성은 정해진 횟수까지만 다시 채워지고 그 이상 쌓이지 않아요.</p>
      </section>

      <section aria-labelledby="ledger-title" className="space-y-2">
        <h2 id="ledger-title" className="text-sm font-semibold">이용 내역</h2>
        {ledger.isPending ? <p className="text-sm text-[var(--muted)]">불러오는 중이에요…</p>
          : ledger.isError ? <p className="text-sm text-[var(--muted)]">내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>
          : entries.length === 0 ? <p className="rounded-2xl bg-[var(--surface)] p-6 text-center text-sm text-[var(--muted)]">아직 이용 내역이 없어요.</p>
          : (
            <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)]">
              {entries.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <p>{REASONS[entry.reason] ?? entry.reason}</p>
                    <p className="text-xs text-[var(--muted)]">{formatDateTime(entry.created_at)}</p>
                  </div>
                  <span className={`shrink-0 font-semibold tabular-nums ${entry.delta > 0 ? "text-[var(--accent)]" : ""}`}>{amount(entry)}</span>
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
