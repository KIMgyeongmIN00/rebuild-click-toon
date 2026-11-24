"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { PoseSilhouette } from "@/components/pose-editor/workshop/pose-silhouette";
import { ULTIMATE_DUO_PRESETS } from "@/components/pose-editor/ultimate-duo-presets";
import { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } from "@/lib/pose/ultimate-rig-presets";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";
import { compositionHref, RECOMMENDED_POSE_IDS } from "@/lib/pose/home-compositions";
import { popularQuery, type PopularEntry } from "@/lib/data/queries";
import { useHydrated } from "@/lib/ui/use-hydrated";

const WINDOWS = [{ id: "realtime", label: "실시간" }, { id: "today", label: "오늘" }, { id: "week", label: "주간" }] as const;
type Window = (typeof WINDOWS)[number]["id"];
type Card = { key: string; label: string; group: string; href: string; figures: SilhouetteFigure[]; change: "up" | "down" | "same" | "new" | null; delta: number };

/** A ranked key as a card; public saved poses live in the feed, so only presets and duos rank here. */
function cardFor(key: string): Omit<Card, "change" | "delta"> | null {
  const [kind, id] = key.split(":");
  if (kind === "preset") {
    const preset = ULTIMATE_RIG_PRESETS.find((item) => item.id === id);
    return preset ? { key, label: preset.label, group: preset.group, href: compositionHref({ preset: id }), figures: [{ pose: ultimatePoseForPreset(preset) }] } : null;
  }
  if (kind === "duo") {
    const preset = ULTIMATE_DUO_PRESETS.find((item) => item.id === id);
    return preset ? { key, label: preset.label, group: "2인", href: compositionHref({ duo: id }), figures: [preset.left, preset.right] } : null;
  }
  return null;
}

function change(entry: PopularEntry): Pick<Card, "change" | "delta"> {
  if (entry.previousRank === null || entry.previousRank > 10) return { change: "new", delta: 0 };
  const delta = entry.previousRank - entry.rank;
  return { change: delta > 0 ? "up" : delta < 0 ? "down" : "same", delta: Math.abs(delta) };
}

/**
 * 실시간 인기 포즈 (H4): top 10 by "이 구도로 만들기" in the chosen window,
 * with ▲▼ against the previous window and NEW. Places without data are
 * filled with the editorial picks, unranked.
 */
export function PopularPoses() {
  const [window, setWindow] = useState<Window>("realtime");
  const hydrated = useHydrated();
  const ranked = useQuery(popularQuery(window)).data;
  const measured = (hydrated ? ranked ?? [] : []).flatMap((entry) => { const card = cardFor(entry.key); return card ? [{ ...card, ...change(entry) }] : []; });
  const taken = new Set(measured.map((card) => card.key));
  const filler = RECOMMENDED_POSE_IDS.flatMap((id) => {
    const card = taken.has(`preset:${id}`) ? null : cardFor(`preset:${id}`);
    return card ? [{ ...card, change: null, delta: 0 }] : [];
  });
  const cards: Card[] = [...measured, ...filler].slice(0, 10);

  return (
    <section aria-labelledby="popular-title" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="popular-title" className="text-lg font-semibold">실시간 인기 포즈</h2>
          <p className="text-xs text-[var(--muted)]">{measured.length ? "다른 사람들이 많이 고른 구도예요. 누르면 바로 작업실에서 시작해요." : "아직 집계 중이라 많이 쓰는 기본 자세를 먼저 보여 드려요."}</p>
        </div>
        <div className="flex items-center gap-3">
          <div role="tablist" aria-label="집계 기간" className="flex gap-1 rounded-full bg-[var(--surface-2)] p-0.5">
            {WINDOWS.map((item) => (
              <button key={item.id} type="button" role="tab" aria-selected={window === item.id} onClick={() => setWindow(item.id)}
                className={`rounded-full px-3 py-1 text-xs transition ${window === item.id ? "bg-[var(--surface)] font-medium shadow-sm" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}>{item.label}</button>
            ))}
          </div>
          <Link href="/workshop?q=" className="shrink-0 text-xs text-[var(--accent)] hover:underline">전체 자세 보기</Link>
        </div>
      </div>
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {cards.map((card, index) => (
          <li key={card.key}>
            <Link href={card.href} className="group relative flex flex-col items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 transition hover:border-[var(--accent)] hover:shadow-md">
              <span className="absolute left-2.5 top-2 text-sm font-bold tabular-nums text-[var(--accent)]">{index + 1}</span>
              {card.change && (
                <span className={`absolute right-2.5 top-2 text-[10px] font-semibold tabular-nums ${card.change === "up" ? "text-[#d9485f]" : card.change === "down" ? "text-[#4c7df0]" : card.change === "new" ? "rounded-full bg-[var(--accent)] px-1.5 text-[var(--accent-fg)]" : "text-[var(--muted)]"}`}
                  aria-label={card.change === "new" ? "새로 진입" : card.change === "same" ? "순위 유지" : `${card.delta}계단 ${card.change === "up" ? "상승" : "하락"}`}>
                  {card.change === "new" ? "NEW" : card.change === "same" ? "–" : `${card.change === "up" ? "▲" : "▼"}${card.delta}`}
                </span>
              )}
              <PoseSilhouette figures={card.figures} className="h-24 w-24 text-[#403748] transition-transform group-hover:scale-105" />
              <span className="text-sm font-medium">{card.label}</span>
              <span className="text-[11px] text-[var(--muted)]">{card.group}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
