import { FIGURE_SPACING, type Figure, type PoseState } from "../../types/pose";
import { createUltimateRigPose } from "./ultimate-rig";
import { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } from "./ultimate-rig-presets";
import { ULTIMATE_DUO_PRESETS } from "../../components/pose-editor/ultimate-duo-presets";

/**
 * Editorial picks: the home page fills the popular ranking (H4) and the
 * feed (H5) with these while there is too little usage data or too few
 * public saves.
 */
export const RECOMMENDED_POSE_IDS = ["contrapposto", "sit", "squat", "run", "jump", "action", "punch", "wave", "think", "selfie"] as const;
export const FEATURED_DUO_IDS = ["talk", "handshake", "high_five", "hug", "clash", "walk_together", "dance", "kneel_look_up", "back_to_back"] as const;

/** A home link into the workroom. */
export type CompositionLink = { preset?: string | null; duo?: string | null };

export function compositionHref(link: { preset: string } | { duo: string }): string {
  return "preset" in link ? `/workshop?preset=${encodeURIComponent(link.preset)}` : `/workshop?duo=${encodeURIComponent(link.duo)}`;
}

/**
 * Loads a home composition into the scene. A single pose keeps the first
 * figure (its id, character and size) alone at the center; a 2-person
 * composition keeps the first two figures' ids and characters. Camera, light
 * and style are left as the user had them. Returns null for an unknown id.
 */
export function sceneWithComposition(scene: PoseState, link: CompositionLink, newId: () => string): PoseState | null {
  const [first, second] = scene.figures;
  const base = (figure: Figure | undefined): Figure => figure
    ? { ...figure, bones: {}, position: [0, 0, 0], rotationY: 0 }
    : { id: newId(), characterId: null, bones: {}, ultimateRigPose: createUltimateRigPose(), position: [FIGURE_SPACING, 0, 0], rotationY: 0, scale: 1 };
  if (link.preset) {
    const preset = ULTIMATE_RIG_PRESETS.find((item) => item.id === link.preset);
    if (!preset) return null;
    return { ...scene, figures: [{ ...base(first), ultimateRigPose: ultimatePoseForPreset(preset) }] };
  }
  if (link.duo) {
    const preset = ULTIMATE_DUO_PRESETS.find((item) => item.id === link.duo);
    if (!preset) return null;
    const place = (figure: Figure, placement: typeof preset.left): Figure => ({ ...figure, position: [...placement.position], rotationY: placement.rotationY, ultimateRigPose: structuredClone(placement.pose) });
    return { ...scene, figures: [place(base(first), preset.left), place(base(second), preset.right)] };
  }
  return null;
}
