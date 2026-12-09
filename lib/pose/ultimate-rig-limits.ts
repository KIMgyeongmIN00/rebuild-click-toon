import { ULTIMATE_JOINTS, type UltimateJointId } from "./ultimate-rig";

/** Experimental artist-facing ranges in degrees, relative to this GLB's identity rest pose.
 * XYZ Euler bounds are independent approximations, not anatomical or collision constraints.
 * They must be validated against the skinned model before use as production hard limits.
 */
type Range = readonly [number, number];
export type JointLimits = readonly [Range, Range, Range];
const range = (x: Range, y: Range, z: Range): JointLimits => [x, y, z];
const locked: Range = [0, 0];
const torso = range([-15, 20], [-20, 20], [-15, 15]);
const neck = range([-15, 20], [-30, 30], [-15, 15]);
const wrist = range([-45, 45], [-30, 30], [-60, 60]);
const hip = range([-100, 35], [-35, 35], [-45, 45]);
const ankle = range([-35, 45], [-15, 15], [-25, 25]);
// Toes: lift up to 60 (−X), curl down to 30 (+X) (분석 문서 5장 질문 3).
const toe = range([-60, 30], locked, locked);

// From the asset: upper limbs extend along ±X, lower limbs along -Y, toes +Z.
// Elbow bends toward +Z, knee toward -Z; mirrored hand curl is a provisional
// convention pending inspection of the hand mesh and animator approval.
function limitsFor(id: UltimateJointId): JointLimits {
  if (id === "root") return range([-35, 35], [-180, 180], [-30, 30]);
  if (["spine", "spine1", "spine2", "chest"].includes(id)) return torso;
  if (["neck", "neck1", "head"].includes(id)) return neck;
  // Clavicles: shrug and reach about ±30 (Y, Z); the twist about the bone stays small (분석 문서 5장 질문 3).
  if (id.startsWith("clavicle_")) return range([-20, 20], [-30, 30], [-30, 30]);
  if (id.startsWith("shoulder_")) return range([-90, 90], [-120, 120], [-120, 120]);
  if (id === "elbow_l") return range([-70, 70], [-145, 0], locked);
  if (id === "elbow_r") return range([-70, 70], [0, 145], locked);
  if (id.startsWith("wrist_")) return wrist;
  if (id.startsWith("hip_")) return hip;
  if (id.startsWith("knee_")) return range([0, 145], locked, locked);
  if (id.startsWith("ankle_")) return ankle;
  if (id.startsWith("toes_")) return toe;
  const left = id.includes("_l");
  if (id.startsWith("thumb_")) return range([-25, 25], [-40, 40], left ? [-65, 15] : [-15, 65]);
  if (id.startsWith("finger")) {
    const first = id.endsWith("1");
    return range(locked, first ? [-15, 15] : locked, left ? [-100, 5] : [-5, 100]);
  }
  throw new Error(`Missing limits for ${id}`);
}

export const ULTIMATE_JOINT_LIMITS: Record<UltimateJointId, JointLimits> = Object.fromEntries(
  (Object.keys(ULTIMATE_JOINTS) as UltimateJointId[]).map((id) => [id, limitsFor(id)]),
) as Record<UltimateJointId, JointLimits>;

/** Clamp an Euler rotation in radians; this does not change or validate stored poses. */
export function clampUltimateRotation(id: UltimateJointId, radians: readonly [number, number, number]): [number, number, number] {
  return ULTIMATE_JOINT_LIMITS[id].map(([min, max], axis) => {
    const value = radians[axis];
    if (!Number.isFinite(value)) throw new Error(`Non-finite rotation for ${id}`);
    return Math.max(min * Math.PI / 180, Math.min(max * Math.PI / 180, value));
  }) as [number, number, number];
}
