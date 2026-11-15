import { FIGURE_Y_MAX, FIGURE_Y_MIN, type Figure } from "../../types/pose";
import type { ReferencePlacement } from "./reference-placement";

/** Identifies the pose and placement used for a reference preview. */
export function referenceFigureSnapshot(figure: Figure): string {
  return JSON.stringify([figure.ultimateRigPose, figure.position, figure.scale]);
}

/** The estimated clearance is relative to a 1.7-unit character, before scale. */
export function referenceFigureHeight(figure: Figure, placement: ReferencePlacement): number {
  if (placement.support === "grounded") return 0;
  if (placement.support !== "airborne" || placement.clearanceRatio === null) return figure.position[1];
  return Math.max(FIGURE_Y_MIN, Math.min(FIGURE_Y_MAX, placement.clearanceRatio * 1.7 * figure.scale));
}
