import { RECOMMENDED_POSE_IDS } from "@/lib/pose/home-compositions";
import type { PopularEntry } from "@/lib/data/queries";
import { compositionInfo, type CompositionInfo } from "./composition-info";

export type ChartRow = CompositionInfo & {
  /** The server's rank; null for an editorial pick that fills an empty place. */
  rank: number | null;
  uses: number | null;
  change: "up" | "down" | "same" | "new" | null;
  delta: number;
  image?: string | null;
};

function change(entry: PopularEntry): Pick<ChartRow, "change" | "delta"> {
  if (entry.previousRank === null || entry.previousRank > 10) return { change: "new", delta: 0 };
  const delta = entry.previousRank - entry.rank;
  return { change: delta > 0 ? "up" : delta < 0 ? "down" : "same", delta: Math.abs(delta) };
}

/**
 * The popular chart exactly as the server ranked it: rank, uses and ▲▼ come
 * from the response, in its order. Poses fill the empty places with the
 * editorial picks (rank null). The home search does not reach the chart.
 * `resultInfo` describes a public result (kept outside so this stays plain TS).
 */
export function chartRows(
  entries: PopularEntry[],
  kind: "pose" | "result",
  resultInfo: (result: NonNullable<PopularEntry["result"]>) => CompositionInfo,
): { rows: ChartRow[]; measured: number } {
  const measured = entries.flatMap((entry): ChartRow[] => {
    const base = { rank: entry.rank, uses: entry.uses, ...change(entry) };
    if (entry.result) return [{ ...resultInfo(entry.result), key: entry.key, image: entry.result.image, ...base }];
    const info = compositionInfo(entry.key);
    return info ? [{ ...info, ...base }] : [];
  });
  const taken = new Set(measured.map((row) => row.key));
  const filler: ChartRow[] = kind === "result" ? [] : ["duo:talk", ...RECOMMENDED_POSE_IDS.map((id) => `preset:${id}`)].flatMap((key) => {
    const info = taken.has(key) ? null : compositionInfo(key);
    return info ? [{ ...info, rank: null, uses: null, change: null, delta: 0 }] : [];
  });
  return { rows: [...measured, ...filler].slice(0, 10), measured: measured.length };
}
