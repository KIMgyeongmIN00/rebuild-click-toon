import { Euler, Quaternion, Vector3 } from "three";
import { type UltimateJointId, type UltimateRigPose } from "./ultimate-rig";
import { clampUltimateRotation } from "./ultimate-rig-limits";
import { ANGLE_CONTROLS, LIMB_CHAINS, LIMB_CONTROLS, parentJoint, type LimbId, type Vec3 } from "./ultimate-rig-data-map";

/**
 * Conversion between the data map's semantic pose and rig rotations. Forward
 * kinematics here is orientation-only and relies on the rig contract that all
 * editable bones and the nodes between them have identity rest rotations.
 * A bone direction does not fix the hand's or foot's own orientation, and a
 * single image does not fix depth: results are proposals for a preview.
 */
export type SemanticPose = {
  /** Figure-frame bone directions [left, up, forward]; any non-zero length. */
  limbs?: Partial<Record<LimbId, Vec3>>;
  /** Semantic degrees in the control's channel order (local X, Y, Z axes). */
  angles?: Record<string, Vec3>;
};

type Joints = UltimateRigPose["joints"];
const RADIANS = Math.PI / 180;
const quaternion = (rotation: readonly number[] | undefined) =>
  new Quaternion().setFromEuler(new Euler(rotation?.[0] ?? 0, rotation?.[1] ?? 0, rotation?.[2] ?? 0, "XYZ"));

/** Orientation of a joint in the figure frame (the root's parent). */
export function worldQuaternion(joints: Joints, id: UltimateJointId | null): Quaternion {
  const result = new Quaternion();
  for (let current = id; current; current = parentJoint(current)) result.premultiply(quaternion(joints[current]));
  return result;
}

function unit(value: Vec3 | undefined): Vector3 | null {
  if (!value || !value.every(Number.isFinite)) return null;
  const vector = new Vector3(...value);
  return vector.lengthSq() < 1e-8 ? null : vector.normalize();
}

/** Hinge rotation that points the lower bone at a target in its parent's frame. */
function solveHinge(id: LimbId, target: Vector3): Vec3 {
  if (id.startsWith("knee_")) {
    const rest = LIMB_CONTROLS[id].rest;
    const bend = Math.atan2(target.z, target.y) - Math.atan2(rest[2], rest[1]);
    return [Math.atan2(Math.sin(bend), Math.cos(bend)), 0, 0];
  }
  // Elbow: Y bends toward local +Z, X swings that bend around the upper arm.
  const side = id.endsWith("_l") ? 1 : -1;
  const bend = Math.acos(Math.max(-1, Math.min(1, target.x * side)));
  const swing = Math.hypot(target.y, target.z) < 1e-6 ? 0 : Math.atan2(-target.y, target.z);
  return [swing, -side * bend, 0];
}

export type SemanticSolveResult = {
  pose: UltimateRigPose;
  /** Joints written by this solve. Everything else is untouched. */
  applied: UltimateJointId[];
  rejected: { id: string; reason: "unknown-control" | "invalid-value" | "parent-missing" | "unreachable"; errorDegrees?: number }[];
};

/**
 * Merge a semantic pose onto `base`. Angle controls are applied first, then
 * each limb is solved proximal to distal against the resulting ancestors.
 * A bone whose clamped result misses its direction by more than
 * `maxErrorDegrees` is left unchanged rather than approximated.
 */
export function solveSemanticPose(input: SemanticPose, base: UltimateRigPose, maxErrorDegrees = 20): SemanticSolveResult {
  const joints: Joints = { ...base.joints };
  const applied: UltimateJointId[] = [];
  const rejected: SemanticSolveResult["rejected"] = [];

  for (const [id, degrees] of Object.entries(input.angles ?? {})) {
    const control = Object.hasOwn(ANGLE_CONTROLS, id) ? ANGLE_CONTROLS[id] : null;
    if (!control) { rejected.push({ id, reason: "unknown-control" }); continue; }
    if (!Array.isArray(degrees) || degrees.length !== 3 || !degrees.every(Number.isFinite)) { rejected.push({ id, reason: "invalid-value" }); continue; }
    for (const { joint, share } of control.members) {
      const current = joints[joint] ?? [0, 0, 0];
      const next = current.map((value, axis) => {
        const channel = control.channels[axis];
        return channel && share[axis] ? channel.sign * degrees[axis] * share[axis] * RADIANS : value;
      }) as Vec3;
      joints[joint] = clampUltimateRotation(joint, next);
      applied.push(joint);
    }
  }

  const limit = maxErrorDegrees * RADIANS;
  for (const [upper, lower] of LIMB_CHAINS) {
    const upperTarget = unit(input.limbs?.[upper]);
    const lowerTarget = unit(input.limbs?.[lower]);
    if (!upperTarget) {
      if (input.limbs?.[upper]) rejected.push({ id: upper, reason: "invalid-value" });
      if (input.limbs?.[lower]) rejected.push({ id: lower, reason: lowerTarget ? "parent-missing" : "invalid-value" });
      continue;
    }
    if (input.limbs?.[lower] && !lowerTarget) rejected.push({ id: lower, reason: "invalid-value" });
    const parentInverse = worldQuaternion(joints, parentJoint(upper)).invert();
    const upperRest = new Vector3(...LIMB_CONTROLS[upper].rest);
    const lowerRest = new Vector3(...LIMB_CONTROLS[lower].rest);
    const upperLocal = upperTarget.clone().applyQuaternion(parentInverse);
    const swing = new Quaternion().setFromUnitVectors(upperRest, upperLocal);

    // The direction leaves the upper bone's twist free. Search it for the
    // value that lets the hinge reach the lower direction, preferring none.
    const evaluate = (twist: number) => {
      const euler = new Euler().setFromQuaternion(new Quaternion().setFromAxisAngle(upperLocal, twist).multiply(swing), "XYZ");
      const upperRotation = clampUltimateRotation(upper, [euler.x, euler.y, euler.z]);
      const upperQuaternion = quaternion(upperRotation);
      const upperError = upperRest.clone().applyQuaternion(upperQuaternion).angleTo(upperLocal);
      let lowerRotation: Vec3 | null = null, lowerError = 0;
      if (lowerTarget) {
        const lowerLocal = lowerTarget.clone().applyQuaternion(parentInverse).applyQuaternion(upperQuaternion.clone().invert());
        lowerRotation = clampUltimateRotation(lower, solveHinge(lower, lowerLocal));
        lowerError = lowerRest.clone().applyQuaternion(quaternion(lowerRotation)).angleTo(lowerLocal);
      }
      const cost = upperError + lowerError + 1e-3 * (Math.abs(twist) + Math.abs(lowerRotation?.[0] ?? 0));
      return { cost, upperRotation, upperError, lowerRotation, lowerError };
    };
    let best = evaluate(0), bestTwist = 0;
    const search = (from: number, to: number, step: number) => {
      for (let twist = from; twist <= to + 1e-9; twist += step) {
        const candidate = evaluate(twist);
        if (candidate.cost < best.cost - 1e-9) { best = candidate; bestTwist = twist; }
      }
    };
    search(-Math.PI, Math.PI, 5 * RADIANS);
    search(bestTwist - 5 * RADIANS, bestTwist + 5 * RADIANS, 0.5 * RADIANS);

    if (best.upperError > limit) {
      rejected.push({ id: upper, reason: "unreachable", errorDegrees: best.upperError / RADIANS });
      if (lowerTarget) rejected.push({ id: lower, reason: "parent-missing" });
      continue;
    }
    joints[upper] = best.upperRotation;
    applied.push(upper);
    if (!best.lowerRotation) continue;
    if (best.lowerError > limit) { rejected.push({ id: lower, reason: "unreachable", errorDegrees: best.lowerError / RADIANS }); continue; }
    joints[lower] = best.lowerRotation;
    applied.push(lower);
  }
  return { pose: { ...base, joints }, applied, rejected };
}

const round = (value: number, digits: number) => Number(value.toFixed(digits)) || 0;

/** Inverse of the solve, for labelled examples: rig rotations to a semantic pose. */
export function describeUltimatePose(pose: UltimateRigPose): Required<SemanticPose> {
  const limbs = Object.fromEntries((Object.keys(LIMB_CONTROLS) as LimbId[]).map((id) => {
    const direction = new Vector3(...LIMB_CONTROLS[id].rest).applyQuaternion(worldQuaternion(pose.joints, id));
    return [id, direction.toArray().map((value) => round(value, 2)) as Vec3];
  })) as Record<LimbId, Vec3>;
  const angles: Record<string, Vec3> = {};
  for (const [id, control] of Object.entries(ANGLE_CONTROLS)) {
    const degrees = control.channels.map((channel, axis) => {
      if (!channel) return 0;
      // Least-squares value reproducing the members' rotations through their shares.
      let weighted = 0, weight = 0;
      for (const { joint, share } of control.members) {
        weighted += (pose.joints[joint]?.[axis] ?? 0) / RADIANS * channel.sign * share[axis];
        weight += share[axis] ** 2;
      }
      return weight ? round(weighted / weight, 0) : 0;
    }) as Vec3;
    if (degrees.some((value) => value !== 0)) angles[id] = degrees;
  }
  return { limbs, angles };
}
