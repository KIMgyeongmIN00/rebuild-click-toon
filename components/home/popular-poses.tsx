"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Flame, Heart } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { PoseSilhouette } from "@/components/pose-editor/workshop/pose-silhouette";
import { exampleImage, picturesFor } from "@/lib/home/example-feed";
import { popularQuery } from "@/lib/data/queries";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { chartNote, chartPhase, chartRows, chartStatus, type ChartRow } from "./popular-rows";
import { resultTitle } from "./feed-detail";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";

const WINDOWS = [{ id: "realtime", label: "실시간" }, { id: "today", label: "오늘" }, { id: "week", label: "주간" }] as const;
type Window = (typeof WINDOWS)[number]["id"];
const KINDS = [{ id: "pose", label: "자세" }, { id: "result", label: "결과" }] as const;
type Kind = (typeof KINDS)[number]["id"];

const silhouette = (figures: { ultimateRigPose?: unknown; position: [number, number, number]; rotationY: number }[]): SilhouetteFigure[] =>
  figures.flatMap((figure) => figure.ultimateRigPose ? [{ pose: figure.ultimateRigPose as SilhouetteFigure["pose"], position: figure.position, rotationY: figure.rotationY }] : []);

/** Likes in the window (heart + number), or the "N회" use count while the server falls back to the ranking before 0011. */
function Count({ row, className }: { row: ChartRow; className: string }) {
  if (row.likes !== null) {
    return <span className={`inline-flex items-center gap-0.5 tabular-nums ${className}`} aria-label={`좋아요 ${row.likes}개`}><Heart size={10} aria-hidden="true" />{row.likes}</span>;
  }
  return row.uses !== null ? <span className={`tabular-nums ${className}`}>{row.uses}회</span> : null;
}

function ChangeMark({ row }: { row: ChartRow }) {
  if (!row.change) return <span className="w-8" />;
  if (row.change === "new") return <span className="w-8 text-right text-[10px] font-bold text-[var(--accent)]">NEW</span>;
  if (row.change === "same") return <span className="w-8 text-right text-[10px] text-[var(--muted)]" aria-label="순위 유지">–</span>;
  return <span className={`w-8 text-right text-[10px] font-semibold tabular-nums ${row.change === "up" ? "text-[#d9485f]" : "text-[#4c7df0]"}`} aria-label={`${row.delta}계단 ${row.change === "up" ? "상승" : "하락"}`}>{row.change === "up" ? "▲" : "▼"}{row.delta}</span>;
}

const SKELETON_WIDTHS = ["w-3/5", "w-2/5", "w-1/2", "w-3/4", "w-2/5", "w-3/5", "w-1/2", "w-2/3", "w-2/5", "w-1/2"];

/**
 * The chart's own layout (big card + 10 rows of 40px) while the ranking
 * loads, so editorial picks do not flash before the real chart.
 */
function ChartSkeleton() {
  const bar = "animate-pulse rounded bg-[var(--surface-2)]";
  return (
    <div aria-busy="true" className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <span role="status" className="sr-only">인기 포즈 순위를 불러오는 중</span>
      <div aria-hidden="true" className="flex flex-col overflow-hidden rounded-xl bg-[var(--surface-2)]">
        <div className="aspect-[4/3] w-full animate-pulse bg-[var(--foreground)]/5 sm:aspect-[4/5]" />
        <div className="space-y-2 p-3">
          <div className="h-5 w-2/3 animate-pulse rounded bg-[var(--foreground)]/10" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-[var(--foreground)]/10" />
          <div className="h-8 animate-pulse rounded-lg bg-[var(--foreground)]/10" />
        </div>
      </div>
      <ol aria-hidden="true" className="flex flex-col">
        {SKELETON_WIDTHS.map((width, index) => (
          <li key={index} className="flex h-10 items-center gap-2 px-2">
            <span className={`h-3 w-4 ${bar}`} />
            <span className={`h-6 w-6 shrink-0 ${bar}`} />
            <span className="min-w-0 flex-1"><span className={`block h-3 ${width} ${bar}`} /></span>
            <span className={`h-3 w-8 ${bar}`} />
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * 실시간 인기 포즈 (H4), beside the hero: 실시간 · 오늘 · 주간 tabs, a big
 * card for the picked place (its picture with the 3D composition) and the
 * server's top 10 by likes in the window, with rank, like counts, ▲▼ and NEW.
 * Presets and duos cannot be liked: they fill empty places, unranked. Poses
 * and public results are ranked separately (자세 / 결과). The home search
 * narrows only the feed.
 */
export function PopularPoses() {
  const [window, setWindow] = useState<Window>("realtime");
  const [kind, setKind] = useState<Kind>("pose");
  // The list picks what the big card shows; only its button opens the workroom.
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const hydrated = useHydrated();
  const ranking = useQuery(popularQuery(window, kind));
  // Skeleton until the ranking answers; the editorial picks only when it answered empty or failed.
  const phase = chartPhase(hydrated, ranking);
  const status = chartStatus(hydrated, ranking);
  const { rows, measured } = chartRows(phase === "ranked" ? ranking.data ?? [] : [], kind, (result) => ({
    key: `result:${result.id}`, label: resultTitle(result.settings, result.figures.length), group: result.figures.length >= 2 ? "공개 결과 · 2인" : "공개 결과",
    href: `/workshop?from=${result.id}&mode=composition`, figures: silhouette(result.figures),
  }), status);
  const note = chartNote(status, kind, measured, rows.length);
  // Editorial picks are numbered only while nothing is ranked (추천 1위 …); beside ranked rows they stay unnumbered.
  const place = (row: ChartRow, index: number) => row.rank ?? (measured ? null : index + 1);
  const pickedIndex = Math.max(0, rows.findIndex((row) => row.key === pickedKey));
  const top = rows[pickedIndex];
  const picture = top && !top.image ? picturesFor(top.key)[0] : undefined;
  const topImage = top?.image ?? (picture ? exampleImage(picture) : null);

  return (
    <section aria-labelledby="popular-title" className="flex flex-col gap-3 rounded-2xl border-2 border-[var(--foreground)]/80 bg-[var(--background)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="popular-title" className="flex items-center gap-1 whitespace-nowrap text-sm font-semibold">
          <Flame size={15} className="text-[#d9485f]" aria-hidden="true" /> 실시간 인기 포즈
          <span className="hidden text-[10px] font-normal text-[var(--muted)] sm:inline">· 1분마다 갱신</span>
        </h2>
        <div className="flex items-center gap-1">
        <div role="tablist" aria-label="순위 종류" className="flex rounded-full bg-[var(--surface-2)] p-1">
          {KINDS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={kind === item.id} onClick={() => { setKind(item.id); setPickedKey(null); }}
              className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] transition ${kind === item.id ? "bg-[var(--foreground)] font-medium text-[var(--background)]" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}>{item.label}</button>
          ))}
        </div>
        <div role="tablist" aria-label="집계 기간" className="flex rounded-full bg-[var(--surface-2)] p-1">
          {WINDOWS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={window === item.id} onClick={() => { setWindow(item.id); setPickedKey(null); }}
              className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] transition ${window === item.id ? "bg-[var(--surface)] font-medium shadow-sm" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}>{item.label}</button>
          ))}
        </div>
        </div>
      </div>
      {phase === "loading" ? <ChartSkeleton /> : (
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {top && (
          <div className="flex flex-col overflow-hidden rounded-xl bg-[var(--surface-2)]">
            <div className="relative aspect-[4/3] w-full sm:aspect-[4/5]">
              {topImage
                // eslint-disable-next-line @next/next/no-img-element -- static example picture or signed result
                ? <img src={topImage} alt={picture?.title ?? top.label} className="absolute inset-0 h-full w-full object-cover" />
                : <PoseSilhouette figures={top.figures} className="absolute inset-0 m-auto h-4/5 w-4/5 text-[#403748]" />}
              <span className="absolute left-2 top-2 rounded-md bg-[var(--foreground)] px-2 py-1 text-[10px] font-semibold text-[var(--background)]">{top.rank !== null ? `${WINDOWS.find((item) => item.id === window)?.label} ${top.rank}위` : measured ? "추천" : `추천 ${pickedIndex + 1}위`}</span>
              {topImage && (
                <span className="absolute bottom-2 right-2 flex h-16 w-14 items-center justify-center rounded-lg bg-[#1f1b24]/85 p-1 text-[#e9e4f0] shadow" title="3D 구도">
                  <PoseSilhouette figures={top.figures} className="h-full w-full" />
                </span>
              )}
            </div>
            <div className="space-y-2 p-3">
              <p className="truncate text-sm font-semibold">{picture?.title ?? top.label}</p>
              <p className="text-[11px] text-[var(--muted)]">{top.label} · {top.group}{(top.likes !== null || top.uses !== null) && <> · <Count row={top} className="align-middle" /></>}</p>
              <Link href={top.href} className="flex items-center justify-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90">이 구도로 만들기 <ArrowRight size={13} aria-hidden="true" /></Link>
            </div>
          </div>
        )}
        <ol className="flex flex-col" aria-label="인기 포즈 순위">
          {rows.map((row, index) => (
            <li key={row.key}>
              <button type="button" aria-pressed={index === pickedIndex} onClick={() => setPickedKey(row.key)}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs transition hover:bg-[var(--surface-2)] ${index === pickedIndex ? "bg-[var(--accent)]/10 font-medium" : ""}`}>
                <span className={`w-4 text-center font-bold tabular-nums ${(place(row, index) ?? 99) <= 3 ? "text-[var(--accent)]" : "text-[var(--muted)]"}`} aria-label={row.rank === null ? "추천" : undefined}>{place(row, index) ?? "–"}</span>
                <PoseSilhouette figures={row.figures} className="h-6 w-6 shrink-0 text-[#403748]" />
                <span className="min-w-0 flex-1 truncate">{row.label}</span>
                <Count row={row} className="text-[10px] text-[var(--muted)]" />
                <ChangeMark row={row} />
              </button>
            </li>
          ))}
        </ol>
      </div>
      )}
      {note && <p role={status === "error" ? "status" : undefined} className={status === "ready" && kind === "result" ? "rounded-xl bg-[var(--surface-2)] p-4 text-center text-xs text-[var(--muted)]" : "text-[10px] text-[var(--muted)]"}>{note}</p>}
    </section>
  );
}
