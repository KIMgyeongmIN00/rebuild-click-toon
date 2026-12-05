import { figureSchema } from "@/types/pose";
import { ultimateRigPoseSchema } from "@/lib/pose/ultimate-rig";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";

export type RankedEntry = { key: string; uses: number; rank: number; previousRank: number | null };

/**
 * Ranks again after the API dropped entries it cannot show (a pose or result made
 * private, a deleted pose), the way SQL rank() does: ties share a place, nothing
 * else leaves a gap. When nothing was dropped the ranks stay exactly the same.
 */
export function rerank<T extends RankedEntry>(entries: T[]): T[] {
  return entries.map((entry) => ({ ...entry, rank: 1 + entries.filter((other) => other.uses > entry.uses).length }));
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
