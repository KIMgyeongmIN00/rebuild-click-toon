import { figureSchema } from "@/types/pose";
import { ultimateRigPoseSchema } from "@/lib/pose/ultimate-rig";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";

/**
 * One ranked place. `likes` is set when the ranking counts likes (popular_by_likes,
 * bootstrap/0011); `uses` only while the API falls back to the older "이 구도로 만들기"
 * ranking (popular_compositions_by_kind, 0016) because 0011 is not applied yet.
 */
export type RankedEntry = { key: string; likes?: number; uses?: number; rank: number; previousRank: number | null };

const score = (entry: RankedEntry) => entry.likes ?? entry.uses ?? 0;

/**
 * Ranks again after the API dropped entries it cannot show (a pose or result made
 * private, a deleted pose), the way SQL dense_rank() does: ties share a place and the
 * next place follows with no gap (1, 2, 2, 3). With nothing dropped the ranks of
 * popular_by_likes stay exactly the same.
 */
export function rerank<T extends RankedEntry>(entries: T[]): T[] {
  return entries.map((entry) => ({ ...entry, rank: 1 + new Set(entries.filter((other) => score(other) > score(entry)).map(score)).size }));
}

/** The figures of a saved pose for the chart's silhouette; owner characters are not included. */
export function savedPoseFigures(scope: string, data: unknown): SilhouetteFigure[] {
  const raw = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  if (scope === "figure") {
    const pose = ultimateRigPoseSchema.safeParse(raw.pose);
    return pose.success ? [{ pose: pose.data }] : [];
  }
  if (scope !== "scene" || !Array.isArray(raw.figures)) return [];
  return raw.figures.flatMap((figure) => {
    const parsed = figureSchema.safeParse(figure);
    return parsed.success && parsed.data.ultimateRigPose
      ? [{ pose: parsed.data.ultimateRigPose, position: parsed.data.position, rotationY: parsed.data.rotationY }]
      : [];
  });
}
