import { Euler, Object3D, Quaternion, Vector3 } from "three";
import { ULTIMATE_JOINTS, type UltimateJointId } from "./ultimate-rig";
import { ULTIMATE_JOINT_LIMITS, clampUltimateRotation } from "./ultimate-rig-limits";
import { solveUltimateLimbIk, type UltimateEffector } from "./ultimate-rig-ik";

/**
 * Analytic two-bone IK for the Ultimate rig (개발 전달 v1.1 §5): the hinge (elbow, knee) is solved
 * in closed form, the upper joint (shoulder, hip) aims the limb at the target, and a pole vector
 * sets the limb's swivel (arms: the chest's (±0.35, −0.45, −0.85), legs: the hips' (±0.12, 0, 1),
 * ± = the limb's side; the rig's local axes are the model's: +X its left, +Y up, +Z forward).
 *
 * Rotations are written as XYZ Euler channels, never through a quaternion clamp:
 * - The hinge changes only its bend channel (elbow Y, knee X), so the forearm twist (elbow X) stays.
 * - The upper joint's new rotation has two XYZ Euler forms; the one inside (or nearest) the joint's
 *   limits wins, then the one nearer the current angles (analysis 4.2: Y beyond ±90° flips).
 * - The end joint (wrist, ankle) can keep a world rotation (the drag's start), within its limits.
 *
 * Mutates the bones of the supplied scene (pass the live figure or a clone). Whether the target
 * was reached is judged on the resulting forward kinematics, so a limit that stops the limb counts.
 * Distances are world units (meters for a figure of scale 1).
 */
export type Euler3 = [number, number, number];
export type LimbIkOptions = {
  /** Clamp every written channel to the joint limits (default true). */
  enforceLimits?: boolean;
  /** World rotation the hand or foot keeps (the drag's start); omitted = it follows the forearm or shin. */
  endWorldQuaternion?: Quaternion | null;
  /** Reach tolerance in world units (default 0.01). */
  tolerance?: number;
  /** Polish a target that limits block with a few bounded descent steps (default false: per-frame drags stay analytic). */
  refine?: boolean;
};
export type LimbIkResult = { rotations: Partial<Record<UltimateJointId, Euler3>>; reached: boolean; distance: number };

export const LIMB_CHAINS: Record<UltimateEffector, { upper: UltimateJointId; hinge: UltimateJointId; channel: 0 | 1; base: UltimateJointId; pole: [number, number, number] }> = {
  wrist_l: { upper: "shoulder_l", hinge: "elbow_l", channel: 1, base: "chest", pole: [0.35, -0.45, -0.85] },
  wrist_r: { upper: "shoulder_r", hinge: "elbow_r", channel: 1, base: "chest", pole: [-0.35, -0.45, -0.85] },
  ankle_l: { upper: "hip_l", hinge: "knee_l", channel: 0, base: "root", pole: [0.12, 0, 1] },
  ankle_r: { upper: "hip_r", hinge: "knee_r", channel: 0, base: "root", pole: [-0.12, 0, 1] },
};

export const LIMB_EFFECTORS = Object.keys(LIMB_CHAINS) as UltimateEffector[];
export function isLimbEffector(id: string | null | undefined): id is UltimateEffector {
  return !!id && id in LIMB_CHAINS;
}
/** The joints a limb's IK writes, top to bottom. */
export function limbChain(effector: UltimateEffector): [UltimateJointId, UltimateJointId, UltimateJointId] {
  const { upper, hinge } = LIMB_CHAINS[effector];
  return [upper, hinge, effector];
}

const AXES = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)] as const;
const TAU = Math.PI * 2;
const wrap = (angle: number) => angle - TAU * Math.round(angle / TAU);

/** World direction a bone's Euler channel turns about: X in the parent frame, then the rotated Y, then Z. */
export function eulerChannelAxis(bone: Object3D, channel: 0 | 1 | 2): Vector3 {
  const axis = AXES[channel].clone();
  if (channel === 2) axis.applyAxisAngle(AXES[1], bone.rotation.y);
  if (channel > 0) axis.applyAxisAngle(AXES[0], bone.rotation.x);
  if (bone.parent) axis.applyQuaternion(bone.parent.getWorldQuaternion(new Quaternion()));
  return axis.normalize();
}

/** How far (radians, summed) an Euler sits outside a joint's limits. */
function violation(id: UltimateJointId, angles: Euler3): number {
  return ULTIMATE_JOINT_LIMITS[id].reduce((sum, [min, max], axis) => {
    const value = angles[axis];
    const lo = min * Math.PI / 180, hi = max * Math.PI / 180;
    return sum + (value < lo ? lo - value : value > hi ? value - hi : 0);
  }, 0);
}

/**
 * The XYZ Euler for a bone-local rotation: of the two equivalent forms (x, y, z) and
 * (x+π, π−y, z+π), the one inside the limits (when enforced), then the one nearer `previous`.
 */
export function pickEuler(id: UltimateJointId, local: Quaternion, previous: Euler3, enforceLimits: boolean): Euler3 {
  const e = new Euler().setFromQuaternion(local, "XYZ");
  const a: Euler3 = [e.x, e.y, e.z];
  const b: Euler3 = [wrap(e.x + Math.PI), wrap(Math.PI - e.y), wrap(e.z + Math.PI)];
  const near = (angles: Euler3) => angles.reduce((sum, value, axis) => sum + Math.abs(wrap(value - previous[axis])), 0);
  // Keep the turn continuous with the current angles (no ±2π jumps in the stored value).
  const settle = (angles: Euler3): Euler3 => angles.map((value, axis) => previous[axis] + wrap(value - previous[axis])) as Euler3;
  const [first, second] = [settle(a), settle(b)];
  const score = (angles: Euler3) => (enforceLimits ? violation(id, angles) * 100 : 0) + near(angles);
  const chosen = score(second) < score(first) - 1e-9 ? second : first;
  return enforceLimits ? clampUltimateRotation(id, chosen) : chosen;
}

function setLocalFromWorld(bone: Object3D, id: UltimateJointId, world: Quaternion, enforceLimits: boolean) {
  const parent = bone.parent ? bone.parent.getWorldQuaternion(new Quaternion()) : new Quaternion();
  const local = parent.invert().multiply(world);
  const angles = pickEuler(id, local, [bone.rotation.x, bone.rotation.y, bone.rotation.z], enforceLimits);
  bone.rotation.set(...angles, "XYZ");
}

/** Hinge angle change (radians) that puts the end `distance` from the root, solved in closed form. */
function hingeDelta(root: Vector3, hinge: Vector3, end: Vector3, axis: Vector3, distance: number, current: number, range: [number, number] | null) {
  const w = hinge.clone().sub(root);
  const v = end.clone().sub(hinge);
  const uw = axis.dot(w), uv = axis.dot(v);
  // |w + R(δ)v|² = |w|² + |v|² + 2(a cos δ + b sin δ + c) (Rodrigues).
  const a = w.dot(v) - uw * uv;
  const b = w.dot(new Vector3().crossVectors(axis, v));
  const c = uw * uv;
  const reachSquared = (delta: number) => w.lengthSq() + v.lengthSq() + 2 * (a * Math.cos(delta) + b * Math.sin(delta) + c);
  const radius = Math.hypot(a, b);
  const phase = Math.atan2(b, a);
  const k = (distance * distance - w.lengthSq() - v.lengthSq()) / 2 - c;
  const spread = radius > 1e-12 ? Math.acos(Math.max(-1, Math.min(1, k / radius))) : 0;
  const candidates = [phase + spread, phase - spread].map(wrap);
  let best = { delta: 0, error: Infinity };
  for (const raw of candidates) {
    let value = current + raw;
    if (range) value = Math.max(range[0], Math.min(range[1], value));
    const delta = value - current;
    const error = Math.abs(Math.sqrt(Math.max(0, reachSquared(delta))) - distance);
    if (error < best.error - 1e-9 || (Math.abs(error - best.error) <= 1e-9 && Math.abs(delta) < Math.abs(best.delta))) best = { delta, error };
  }
  // Every allowed value overshoots: a limit end is closest.
  if (range) for (const edge of range) {
    const delta = edge - current;
    const error = Math.abs(Math.sqrt(Math.max(0, reachSquared(delta))) - distance);
    if (error < best.error - 1e-9) best = { delta, error };
  }
  return best.delta;
}

export function solveLimbIkAnalytic(scene: Object3D, effector: UltimateEffector, target: Vector3, options: LimbIkOptions = {}): LimbIkResult {
  const enforceLimits = options.enforceLimits ?? true;
  const tolerance = options.tolerance ?? 0.01;
  if (![target.x, target.y, target.z, tolerance].every(Number.isFinite) || tolerance <= 0) throw new RangeError("Invalid IK target or tolerance");
  const chain = LIMB_CHAINS[effector];
  if (!chain) throw new RangeError("Unsupported IK effector");
  const node = (id: UltimateJointId) => scene.getObjectByName(ULTIMATE_JOINTS[id].node);
  const upper = node(chain.upper), hinge = node(chain.hinge), end = node(effector), base = node(chain.base);
  if (!upper || !hinge || !end || !base) throw new Error("Ultimate rig limb bones are missing");
  if (enforceLimits) for (const [bone, id] of [[upper, chain.upper], [hinge, chain.hinge]] as const) {
    bone.rotation.set(...clampUltimateRotation(id, [bone.rotation.x, bone.rotation.y, bone.rotation.z]), "XYZ");
  }
  scene.updateWorldMatrix(true, true);
  const at = (object: Object3D) => object.getWorldPosition(new Vector3());

  // 1. Hinge: the elbow or knee bend that puts the hand or foot at the target's distance.
  const root = at(upper);
  const distance = target.distanceTo(root);
  const range = enforceLimits ? ULTIMATE_JOINT_LIMITS[chain.hinge][chain.channel].map((degrees) => degrees * Math.PI / 180) as [number, number] : null;
  const current = hinge.rotation.toArray()[chain.channel] as number;
  const delta = hingeDelta(root, at(hinge), at(end), eulerChannelAxis(hinge, chain.channel), distance, current, range);
  if (chain.channel === 0) hinge.rotation.x = current + delta; else hinge.rotation.y = current + delta;
  scene.updateWorldMatrix(true, true);

  // 2. Aim: turn the upper joint so the hand or foot points at the target, then swivel the
  //    elbow or knee toward the pole around that line.
  const reach = at(end).sub(root);
  const goal = target.clone().sub(root);
  if (reach.lengthSq() > 1e-12 && goal.lengthSq() > 1e-12) {
    const line = goal.clone().normalize();
    const aim = new Quaternion().setFromUnitVectors(reach.normalize(), line);
    const bend = at(hinge).sub(root).applyQuaternion(aim);
    const pole = new Vector3(...chain.pole).normalize().applyQuaternion(base.getWorldQuaternion(new Quaternion()));
    const bendFlat = bend.sub(line.clone().multiplyScalar(bend.dot(line)));
    const poleFlat = pole.sub(line.clone().multiplyScalar(pole.dot(line)));
    let swivel = 0;
    if (bendFlat.lengthSq() > 1e-10 && poleFlat.lengthSq() > 1e-10) {
      bendFlat.normalize(); poleFlat.normalize();
      swivel = Math.acos(Math.max(-1, Math.min(1, bendFlat.dot(poleFlat))));
      if (new Vector3().crossVectors(bendFlat, poleFlat).dot(line) < 0) swivel = -swivel;
    }
    const startWorld = upper.getWorldQuaternion(new Quaternion());
    const startAngles = upper.rotation.toArray().slice(0, 3) as Euler3;
    const place = (angle: number) => {
      upper.rotation.set(...startAngles, "XYZ");
      const turn = new Quaternion().setFromAxisAngle(line, angle).multiply(aim);
      setLocalFromWorld(upper, chain.upper, turn.multiply(startWorld.clone()), enforceLimits);
      scene.updateWorldMatrix(true, true);
      return at(end).distanceTo(target);
    };
    let best = { angle: swivel, miss: place(swivel) };
    // A limit (shoulder, hip) can stop the pole's swivel short: look around it, nearest first.
    if (enforceLimits && best.miss > tolerance) {
      for (let step = 1; step <= 12 && best.miss > tolerance; step++) {
        for (const sign of [1, -1]) {
          const angle = swivel + sign * step * Math.PI / 12;
          const miss = place(angle);
          if (miss < best.miss - 1e-6) best = { angle, miss };
        }
      }
      place(best.angle);
    }
  }

  // 3. The hand or foot keeps its world rotation, as far as the wrist or ankle allows.
  const keep = options.endWorldQuaternion;
  if (keep) { setLocalFromWorld(end, effector, keep.clone(), enforceLimits); scene.updateWorldMatrix(true, true); }

  let residual = at(end).distanceTo(target);
  if (options.refine && residual > tolerance && enforceLimits) {
    // A limit stopped the closed form short: let the bounded search look around it.
    solveUltimateLimbIk(scene, effector, target, tolerance, true);
    if (keep) setLocalFromWorld(end, effector, keep.clone(), enforceLimits);
    scene.updateWorldMatrix(true, true);
    residual = at(end).distanceTo(target);
  }
  const angles = (bone: Object3D): Euler3 => [bone.rotation.x, bone.rotation.y, bone.rotation.z];
  return {
    rotations: { [chain.upper]: angles(upper), [chain.hinge]: angles(hinge), ...(keep ? { [effector]: angles(end) } : {}) },
    reached: residual <= tolerance,
    distance: residual,
  };
}
