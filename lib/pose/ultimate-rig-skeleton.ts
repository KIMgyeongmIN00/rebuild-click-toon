import type { UltimateJointId } from "./ultimate-rig";

/**
 * The bone lines the workroom draws over the mannequin, by GLB node name
 * (`public/models/ultimate-bony.glb`). A line runs from a node to one of its
 * descendants; `_End` nodes are the rig's own tips (head top, toe tip, fingertip).
 *
 * `taper`: the four limb segments, widest at the joint that moves them and
 * narrowing toward the next one (upper arm from the shoulder, forearm from the
 * elbow, thigh from the hip, shin from the knee). Every other line is thin.
 * Widths are in meters on the figure (`width`: [at `from`, at `to`]), turned into
 * pixels by the view's scale. `side` picks the left / right / trunk color.
 */
export type SkeletonSegment = { from: string; to: string; side: "l" | "r" | "c"; taper?: readonly [number, number] };

const TRUNK = ["Hips", "Spine", "Spine1", "Spine2", "Chest", "Neck", "Neck1", "Head", "Head_End"];
const DIGITS = [["Thumb", 3], ["Index", 3], ["Middle", 3], ["Ring", 3], ["Pinky", 3]] as const;

/** Limb widths in meters (the mannequin's upper arm is about 9 cm across at the shoulder ball). */
export const TAPER_WIDTH = {
  upperArm: [0.075, 0.03], forearm: [0.06, 0.025], thigh: [0.095, 0.04], shin: [0.075, 0.03],
} as const;
/** Thin connecting lines, in meters. */
export const THIN_WIDTH = 0.012;

function side(prefix: "Left" | "Right"): SkeletonSegment[] {
  const s = prefix === "Left" ? "l" : "r";
  const n = (name: string) => `${prefix}${name}`;
  return [
    { from: "Chest", to: n("Shoulder"), side: s },
    { from: n("Shoulder"), to: n("UpperArm"), side: s },
    { from: n("UpperArm"), to: n("LowerArm"), side: s, taper: TAPER_WIDTH.upperArm },
    { from: n("LowerArm"), to: n("Hand"), side: s, taper: TAPER_WIDTH.forearm },
    ...DIGITS.flatMap(([digit, count]) => {
      const chain = [n("Hand"), ...Array.from({ length: count }, (_, index) => n(`${digit}${index + 1}`)), n(`${digit}_End`)];
      return chain.slice(1).map((to, index): SkeletonSegment => ({ from: chain[index], to, side: s }));
    }),
    { from: "Hips", to: n("UpperLeg"), side: s },
    { from: n("UpperLeg"), to: n("LowerLeg"), side: s, taper: TAPER_WIDTH.thigh },
    { from: n("LowerLeg"), to: n("Foot"), side: s, taper: TAPER_WIDTH.shin },
    { from: n("Foot"), to: n("Toes"), side: s },
    { from: n("Toes"), to: n("Toes_End"), side: s },
  ];
}

export const SKELETON_SEGMENTS: readonly SkeletonSegment[] = [
  ...TRUNK.slice(1).map((to, index): SkeletonSegment => ({ from: TRUNK[index], to, side: "c" })),
  ...side("Right"),
  ...side("Left"),
];

/** Point size in CSS pixels by tier (개발 전달 v1.1 §4): desktop, then touch / narrow screens. */
export const DOT_SIZE = {
  end: [18, 22], main: [14, 18], aux: [10, 13], finger: [9, 13],
} as const;
/** Extra hit area around a point's edge, in CSS pixels: mouse, touch. */
export const DOT_HIT_PAD = [7, 12] as const;
/** Movement that turns a press into a drag, in CSS pixels: mouse, touch. */
export const DRAG_THRESHOLD = [5, 8] as const;

/** The 13 points shown with "관절 점 상시 표시" off: hips, head, chest, and each limb's main joints. */
export const BASE_DOTS: readonly UltimateJointId[] = [
  "root", "head", "chest", "shoulder_l", "shoulder_r", "elbow_l", "elbow_r", "wrist_l", "wrist_r", "knee_l", "knee_r", "ankle_l", "ankle_r",
];
