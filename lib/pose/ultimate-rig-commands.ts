import { ULTIMATE_JOINT_LIMITS } from "./ultimate-rig-limits";
import type { UltimateJointId, UltimateRigPose } from "./ultimate-rig";

/** UI bounds, not a claim about actual human height. One means the original size. */
export const FIGURE_SCALE_RANGE = [0.5, 2] as const;

function finite(value: number, name: string): number {
  if (!Number.isFinite(value)) throw new Error(`${name} must be finite`);
  return value;
}

function bounded(value: number, min: number, max: number) {
  finite(value, "value");
  const applied = Math.max(min, Math.min(max, value));
  return { requested: value, applied, limited: applied !== value };
}

export function clampFigureScale(scale: number) {
  return bounded(scale, ...FIGURE_SCALE_RANGE);
}

/**
 * Place the lowest supplied world-space support point on floorY by translating
 * the entire figure vertically. The caller must supply all support points that
 * must not penetrate, after world matrices are updated. This is not physics,
 * gravity, mesh collision or a guarantee for points not supplied by the caller.
 */
export function groundRootOffset(supportPointYs: readonly number[], floorY = 0): number {
  finite(floorY, "floorY");
  if (!supportPointYs.length) throw new Error("At least one support point is required");
  return floorY - Math.min(...supportPointYs.map((y) => finite(y, "support point")));
}

export type SquatGeometry = {
  /** Bone-local lengths, measured in the same unit. */
  upperLeg: number;
  lowerLeg: number;
  /** atan2(-lower-leg rest Z, -lower-leg rest Y), radians. */
  lowerRestPitch: number;
};

type LegAngles = { hip: number; knee: number; ankle: number; hipDrop: number };
const radians = Math.PI / 180;

/**
 * Analytic planar two-segment squat. Assumes vertical upper-leg rest direction,
 * both legs have this same geometry, aligned local X axes, and an upright pelvis.
 * Maintains each ankle's rest Z and foot pitch, not full sole/mesh contact.
 * Existing hip/knee/ankle rotations are deliberately replaced, not composed.
 */
function legAtKnee(knee: number, geometry: SquatGeometry): LegAngles {
  const { upperLeg: a, lowerLeg: b, lowerRestPitch: beta } = geometry;
  const c = a + b * Math.cos(knee + beta);
  const d = b * Math.sin(knee + beta);
  const radius = Math.hypot(c, d);
  const argument = b * Math.sin(beta) / radius;
  if (!Number.isFinite(argument) || Math.abs(argument) > 1) throw new Error("Squat geometry is unreachable");
  const hip = Math.asin(argument) - Math.atan2(d, c);
  const ankle = -hip - knee;
  const hipDrop = a + b * Math.cos(beta) - a * Math.cos(hip) - b * Math.cos(hip + knee + beta);
  return { hip, knee, ankle, hipDrop };
}

function withinLimits(angles: LegAngles): boolean {
  return (["l", "r"] as const).every((side) =>
    (["hip", "knee", "ankle"] as const).every((part) => {
      const [min, max] = ULTIMATE_JOINT_LIMITS[`${part}_${side}`][0];
      const angle = angles[part];
      return angle >= min * radians - 1e-10 && angle <= max * radians + 1e-10;
    }),
  );
}

export function solveSquat(depth: number, geometry: SquatGeometry) {
  const request = bounded(depth, 0, 1);
  finite(geometry.upperLeg, "upperLeg");
  finite(geometry.lowerLeg, "lowerLeg");
  finite(geometry.lowerRestPitch, "lowerRestPitch");
  if (geometry.upperLeg <= 0 || geometry.lowerLeg <= 0 || Math.abs(geometry.lowerRestPitch) > Math.PI / 4) {
    throw new Error("Invalid squat geometry");
  }
  // Find the first point at which any configured joint range is exceeded.
  // These artist-selected Euler limits are approximate, not anatomical proof.
  let low = 0;
  let high = Math.min(ULTIMATE_JOINT_LIMITS.knee_l[0][1], ULTIMATE_JOINT_LIMITS.knee_r[0][1]) * radians;
  for (let i = 0; i < 48; i++) {
    const middle = (low + high) / 2;
    if (withinLimits(legAtKnee(middle, geometry))) low = middle;
    else high = middle;
  }
  const angles = legAtKnee(low * request.applied, geometry);
  const joints = Object.fromEntries((["l", "r"] as const).flatMap((side) =>
    (["hip", "knee", "ankle"] as const).map((part) => [`${part}_${side}`, [angles[part], 0, 0]]),
  )) as Partial<Record<UltimateJointId, [number, number, number]>>;
  return { ...request, joints, hipDrop: angles.hipDrop, maxKneeRadians: low };
}

/** Apply the explicit six-joint replacement without mutating the original pose. */
export function applySquat(pose: UltimateRigPose, depth: number, geometry: SquatGeometry) {
  const result = solveSquat(depth, geometry);
  return { ...result, pose: { ...pose, joints: { ...pose.joints, ...result.joints } } };
}
