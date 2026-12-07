import { figureSchema } from "@/types/pose";
import { ultimateRigPoseSchema } from "@/lib/pose/ultimate-rig";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";

/** One ranked place in the likes chart (popular_by_likes, bootstrap/0011). */
export type RankedEntry = { key: string; likes: number; rank: number; previousRank: number | null };

/**
 * Ranks again after the API dropped entries it cannot show (a pose or result made
 * private, a deleted pose), the way SQL dense_rank() does: ties share a place and the
 * next place follows with no gap (1, 2, 2, 3). With nothing dropped the ranks of
 * popular_by_likes stay exactly the same.
 */
export function rerank<T extends RankedEntry>(entries: T[]): T[] {
  const scores = [...new Set(entries.map((entry) => entry.likes))].sort((a, b) => b - a);
  return entries.map((entry) => ({ ...entry, rank: scores.indexOf(entry.likes) + 1 }));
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
