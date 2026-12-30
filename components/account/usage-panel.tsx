"use client";

import { useT } from "@/lib/i18n/client";
import Link from "next/link";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Camera, Gift, Image as ImageIcon, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HourlyUsage } from "@/components/pose-editor/hourly-usage";
import { ResultThumb } from "@/components/result-thumb";
import { quotaQuery, usageHistoryQuery, type UsageItem } from "@/lib/data/queries";
import { PAINT_STYLES, type PaintStyle } from "@/lib/pose/paint-styles";
import { friendlyGenerationFailure } from "@/lib/ui/friendly-error";
import { generationsLeft, priceNote, returnHours } from "@/lib/quota";
import { formatCredits, formatDateTime } from "./format";
import { EmptyState } from "@/components/ui/empty-state";

const STATUS = {
  done: { label: "완료", tone: "bg-[var(--accent)]/10 text-[var(--accent)]" },
  failed: { label: "실패", tone: "bg-[var(--danger)]/10 text-[var(--danger)]" },
  queued: { label: "대기 중", tone: "bg-[var(--surface-2)] text-[var(--muted)]" },
  processing: { label: "만드는 중", tone: "bg-[var(--surface-2)] text-[var(--muted)]" },
} as const;

function GenerationRow({ item }: { item: Extract<UsageItem, { type: "generation" }> }) {
  const t = useT();
  const style = item.style && item.style in PAINT_STYLES ? PAINT_STYLES[item.style as PaintStyle].label : null;
  const details = [item.characters.join(" · "), style, item.aspect].filter(Boolean).join(" · ");
  return (
    <li className="flex gap-3 px-4 py-3 text-sm">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--surface-2)]">
        {item.thumbUrl || item.resultUrl ? <ResultThumb id={item.id} thumbUrl={item.thumbUrl} resultUrl={item.resultUrl} alt="" className="h-full w-full object-cover" /> : <ImageIcon size={18} className="text-[var(--muted)]" aria-hidden="true" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-medium">{item.kind === "concept" ? t("캐릭터 컨셉") : t("포즈 이미지")}</span>
          {item.retry && <span className="flex items-center rounded bg-[var(--surface-2)] px-2 py-1 text-[10px] text-[var(--muted)]"><RotateCcw size={10} aria-hidden="true" /> {t("같은 조건 재시도")}</span>}
          <span className={`rounded px-2 py-1 text-[11px] ${STATUS[item.status].tone}`}>{t(STATUS[item.status].label)}</span>
        </div>
        {details && <p className="truncate text-xs text-[var(--muted)]">{t(details)}</p>}
        {item.status === "failed" && <p className="text-xs text-[var(--danger)]">{t(friendlyGenerationFailure(item.error))}</p>}
        <p className="text-xs text-[var(--muted)]">{formatDateTime(t, item.createdAt)}</p>
      </div>
      {item.credits !== 0 && <span className="shrink-0 self-center text-sm font-semibold tabular-nums">{formatCredits(t, item.credits)}</span>}
    </li>
  );
}

/** 사용 내역: plan usage and hourly limits on top, then generations and photo analyses. */
export function UsagePanel() {
  const t = useT();
  const quota = useQuery(quotaQuery).data;
  const history = useInfiniteQuery(usageHistoryQuery);
  const items = history.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="space-y-6">
      <section className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <p className="flex items-center gap-2 text-xs font-medium"><Gift size={14} className="text-[var(--accent)]" aria-hidden="true" /> {quota ? t("{0} 플랜", t(quota.plan.name)) : t("플랜")}</p>
          <p className="text-sm font-semibold">{!quota ? "—" : quota.unlimited ? t("포즈 생성 · 컨셉아트 무제한") : quota.plan.kind === "free" || quota.paid === 0 ? t("무료 생성 {0}회 남음", quota.free) : t("보유 {0} 크레딧 · 포즈 생성 {1}회분", quota.paid.toLocaleString(t.tag), generationsLeft(quota))}</p>
          <p className="text-xs text-[var(--muted)]">{!quota || quota.unlimited ? null : quota.plan.kind === "free" ? t("무료 생성은 최대 {0}회이고, 쓴 만큼 {1}시간 뒤 1회씩 다시 채워져요.", quota.plan.dailyFreeCredits, returnHours(quota)) : t("{0}이 차감돼요.", t(priceNote(quota)))}</p>
        </div>
        <div className="space-y-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <p className="text-xs font-medium">{t("시간당 횟수 · 이미지 생성")}</p>
          <HourlyUsage kind="generation" />
          <p className="pt-1 text-xs font-medium">{t("시간당 횟수 · 사진 분석")}</p>
          <HourlyUsage kind="reference" />
          <p className="pt-1 text-xs font-medium">{t("하루 횟수 · 캐릭터 등록")}</p>
          <HourlyUsage kind="character" />
        </div>
      </section>

      <section aria-labelledby="usage-title" className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="usage-title" className="text-sm font-semibold">{t("사용 내역")}</h2>
          <Link href="/gallery" className="text-xs text-[var(--accent)] hover:underline">{t("완성된 이미지는 내 작품에서")}</Link>
        </div>
        {history.isPending ? <p className="text-sm text-[var(--muted)]">{t("불러오는 중이에요…")}</p>
          : history.isError ? <p className="text-sm text-[var(--muted)]">{t("사용 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.")}</p>
          : items.length === 0 ? <EmptyState>{t("아직 사용 내역이 없어요.")}</EmptyState>
          : (
            <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)]">
              {items.map((item) => item.type === "photo" ? (
                <li key={`photo-${item.id}`} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)]"><Camera size={18} className="text-[var(--muted)]" aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <p className="font-medium">{t("사진 자세 분석")}</p>
                    <p className="text-xs text-[var(--muted)]">{t("{0} · 올린 사진은 24시간 이내에 삭제돼요", formatDateTime(t, item.createdAt))}</p>
                  </div>
                </li>
              ) : <GenerationRow key={item.id} item={item} />)}
            </ul>
          )}
        {history.hasNextPage && (
          <Button type="button" variant="secondary" size="sm" className="w-full" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
            {history.isFetchingNextPage ? t("불러오는 중…") : t("이전 내역 더 보기")}
          </Button>
        )}
      </section>
    </div>
  );
}
