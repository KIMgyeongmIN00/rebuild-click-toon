import { RECOMMENDED_POSE_IDS } from "@/lib/pose/home-compositions";
import type { PopularEntry } from "@/lib/data/queries";
import { compositionInfo, type CompositionInfo } from "./composition-info";

export type ChartRow = CompositionInfo & {
  /** The server's rank; null for an editorial pick that fills an empty place. */
  rank: number | null;
  /** Likes in the window; null for an editorial pick (it cannot be liked) or the fallback ranking. */
  likes: number | null;
  /** "이 구도로 만들기" count, only when the server fell back to the ranking before bootstrap/0011. */
  uses: number | null;
  change: "up" | "down" | "same" | "new" | null;
  delta: number;
  image?: string | null;
};

/** A public saved pose ranked under saved:<id>; the API only sends public ones. */
function savedInfo(key: string, saved: NonNullable<PopularEntry["saved"]>): CompositionInfo {
  return {
    key, label: saved.name, group: saved.figures.length >= 2 ? "공개 자세 · 2인" : "공개 자세",
    href: `/workshop?saved=${encodeURIComponent(saved.id)}`, figures: saved.figures,
  };
}

/**
 * What the chart shows: a skeleton until the ranking query has answered (and
 * through hydration, so the server HTML matches), the server ranking when it
 * has entries, and the editorial picks only once it answered with nothing or
 * failed with nothing cached. A failed refetch keeps the last ranking.
 */
export type ChartPhase = "loading" | "ranked" | "fallback";
export function chartPhase(hydrated: boolean, query: { status: "pending" | "error" | "success"; data?: PopularEntry[] }): ChartPhase {
  if (!hydrated) return "loading";
  if (query.data?.length) return "ranked";
  return query.status === "pending" ? "loading" : "fallback";
}

function change(entry: PopularEntry): Pick<ChartRow, "change" | "delta"> {
  if (entry.previousRank === null || entry.previousRank > 10) return { change: "new", delta: 0 };
  const delta = entry.previousRank - entry.rank;
  return { change: delta > 0 ? "up" : delta < 0 ? "down" : "same", delta: Math.abs(delta) };
}

/**
 * The popular chart exactly as the server ranked it: rank, likes and ▲▼ come
 * from the response, in its order. Poses fill the empty places with the
 * editorial picks (rank null): presets and duos cannot be liked, so they never rank. The home search does not reach the chart.
 * `resultInfo` describes a public result (kept outside so this stays plain TS).
 */
export function chartRows(
  entries: PopularEntry[],
  kind: "pose" | "result",
  resultInfo: (result: NonNullable<PopularEntry["result"]>) => CompositionInfo,
): { rows: ChartRow[]; measured: number } {
  const measured = entries.flatMap((entry): ChartRow[] => {
    const base = { rank: entry.rank, likes: entry.likes ?? null, uses: entry.likes === undefined ? entry.uses ?? null : null, ...change(entry) };
    if (entry.result) return [{ ...resultInfo(entry.result), key: entry.key, image: entry.result.image, ...base }];
    if (entry.saved) return [{ ...savedInfo(entry.key, entry.saved), image: entry.saved.image, ...base }];
    const info = compositionInfo(entry.key);
    return info ? [{ ...info, ...base }] : [];
  });
  const taken = new Set(measured.map((row) => row.key));
  const filler: ChartRow[] = kind === "result" ? [] : ["duo:talk", ...RECOMMENDED_POSE_IDS.map((id) => `preset:${id}`)].flatMap((key) => {
    const info = taken.has(key) ? null : compositionInfo(key);
    return info ? [{ ...info, rank: null, likes: null, uses: null, change: null, delta: 0 }] : [];
  });
  return { rows: [...measured, ...filler].slice(0, 10), measured: measured.length };
}
