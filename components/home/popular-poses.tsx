"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Flame } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { PoseSilhouette } from "@/components/pose-editor/workshop/pose-silhouette";
import { RECOMMENDED_POSE_IDS } from "@/lib/pose/home-compositions";
import { exampleImage, picturesFor } from "@/lib/home/example-feed";
import { popularQuery, type PopularEntry } from "@/lib/data/queries";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { compositionInfo, type CompositionInfo } from "./composition-info";

const WINDOWS = [{ id: "realtime", label: "실시간" }, { id: "today", label: "오늘" }, { id: "week", label: "주간" }] as const;
type Window = (typeof WINDOWS)[number]["id"];
type Row = CompositionInfo & { uses: number | null; change: "up" | "down" | "same" | "new" | null; delta: number };

function change(entry: PopularEntry): Pick<Row, "change" | "delta"> {
  if (entry.previousRank === null || entry.previousRank > 10) return { change: "new", delta: 0 };
  const delta = entry.previousRank - entry.rank;
  return { change: delta > 0 ? "up" : delta < 0 ? "down" : "same", delta: Math.abs(delta) };
}

function ChangeMark({ row }: { row: Row }) {
  if (!row.change) return <span className="w-8" />;
  if (row.change === "new") return <span className="w-8 text-right text-[10px] font-bold text-[var(--accent)]">NEW</span>;
  if (row.change === "same") return <span className="w-8 text-right text-[10px] text-[var(--muted)]" aria-label="순위 유지">–</span>;
  return <span className={`w-8 text-right text-[10px] font-semibold tabular-nums ${row.change === "up" ? "text-[#d9485f]" : "text-[#4c7df0]"}`} aria-label={`${row.delta}계단 ${row.change === "up" ? "상승" : "하락"}`}>{row.change === "up" ? "▲" : "▼"}{row.delta}</span>;
}

/**
 * 실시간 인기 포즈 (H4), beside the hero: 실시간 · 오늘 · 주간 tabs, a big
 * card for first place (its picture with the 3D composition) and places
 * 1-10 with use counts, ▲▼ and NEW. Places without data are filled with the
 * editorial picks, unranked.
 */
export function PopularPoses() {
  const [window, setWindow] = useState<Window>("realtime");
  // The list picks what the big card shows; only its button opens the workroom.
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const hydrated = useHydrated();
  const ranked = useQuery(popularQuery(window)).data;
  const measured: Row[] = (hydrated ? ranked ?? [] : []).flatMap((entry) => {
    const info = compositionInfo(entry.key);
    return info ? [{ ...info, uses: entry.uses, ...change(entry) }] : [];
  });
  const taken = new Set(measured.map((row) => row.key));
  const filler: Row[] = ["duo:talk", ...RECOMMENDED_POSE_IDS.map((id) => `preset:${id}`)].flatMap((key) => {
    const info = taken.has(key) ? null : compositionInfo(key);
    return info ? [{ ...info, uses: null, change: null, delta: 0 }] : [];
  });
  const rows = [...measured, ...filler].slice(0, 10);
  const pickedIndex = Math.max(0, rows.findIndex((row) => row.key === pickedKey));
  const top = rows[pickedIndex];
  const picture = top ? picturesFor(top.key)[0] : undefined;

  return (
    <section aria-labelledby="popular-title" className="flex flex-col gap-3 rounded-2xl border-2 border-[var(--foreground)]/80 bg-[var(--background)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="popular-title" className="flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold">
          <Flame size={15} className="text-[#d9485f]" aria-hidden="true" /> 실시간 인기 포즈
          <span className="hidden text-[10px] font-normal text-[var(--muted)] sm:inline">· 1분마다 갱신</span>
        </h2>
        <div role="tablist" aria-label="집계 기간" className="flex gap-0.5 rounded-full bg-[var(--surface-2)] p-0.5">
          {WINDOWS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={window === item.id} onClick={() => { setWindow(item.id); setPickedKey(null); }}
              className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] transition ${window === item.id ? "bg-[var(--surface)] font-medium shadow-sm" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}>{item.label}</button>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {top && (
          <div className="flex flex-col overflow-hidden rounded-xl bg-[var(--surface-2)]">
            <div className="relative aspect-[4/3] w-full sm:aspect-[4/5]">
              {picture
                // eslint-disable-next-line @next/next/no-img-element -- static example picture
                ? <img src={exampleImage(picture)} alt={picture.title} className="absolute inset-0 h-full w-full object-cover" />
                : <PoseSilhouette figures={top.figures} className="absolute inset-0 m-auto h-4/5 w-4/5 text-[#403748]" />}
              <span className="absolute left-2 top-2 rounded-md bg-[var(--foreground)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--background)]">{measured.length ? `${WINDOWS.find((item) => item.id === window)?.label} ${pickedIndex + 1}위` : `추천 ${pickedIndex + 1}위`}</span>
              {picture && (
                <span className="absolute bottom-2 right-2 flex h-16 w-14 items-center justify-center rounded-lg bg-[#1f1b24]/85 p-1 text-[#e9e4f0] shadow" title="3D 구도">
                  <PoseSilhouette figures={top.figures} className="h-full w-full" />
                </span>
              )}
            </div>
            <div className="space-y-2 p-2.5">
              <p className="truncate text-sm font-semibold">{picture?.title ?? top.label}</p>
              <p className="text-[11px] text-[var(--muted)]">{top.label} · {top.group}{top.uses !== null ? ` · ${top.uses}회 사용` : ""}</p>
              <Link href={top.href} className="flex items-center justify-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90">이 구도로 만들기 <ArrowRight size={13} aria-hidden="true" /></Link>
            </div>
          </div>
        )}
        <ol className="flex flex-col" aria-label="인기 포즈 순위">
          {rows.map((row, index) => (
            <li key={row.key}>
              <button type="button" aria-pressed={index === pickedIndex} onClick={() => setPickedKey(row.key)}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-[var(--surface-2)] ${index === pickedIndex ? "bg-[var(--accent)]/10 font-medium" : ""}`}>
                <span className={`w-4 text-center font-bold tabular-nums ${index < 3 ? "text-[var(--accent)]" : "text-[var(--muted)]"}`}>{index + 1}</span>
                <PoseSilhouette figures={row.figures} className="h-6 w-6 shrink-0 text-[#403748]" />
                <span className="min-w-0 flex-1 truncate">{row.label}</span>
                {row.uses !== null && <span className="text-[10px] tabular-nums text-[var(--muted)]">{row.uses}회</span>}
                <ChangeMark row={row} />
              </button>
            </li>
          ))}
        </ol>
      </div>
      {!measured.length && <p className="text-[10px] text-[var(--muted)]">아직 집계 중이라 많이 쓰는 기본 구도를 먼저 보여 드려요.</p>}
    </section>
  );
}
