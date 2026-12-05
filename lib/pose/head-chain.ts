import type { UltimateJointId } from "./ultimate-rig";
import { clampUltimateRotation, ULTIMATE_JOINT_LIMITS } from "./ultimate-rig-limits";

type Vec3 = [number, number, number];
type Axis = 0 | 1 | 2;

/**
 * Head handle chain, child first: overflow past the head's limit goes to
 * `neck1`, then `neck`. All three bones share the asset's identity rest
 * orientation (checked in `public/models/ultimate-bony.glb`), so the same
 * XYZ Euler channel turns each of them the same way.
 */
export const HEAD_CHAIN: readonly UltimateJointId[] = ["head", "neck1", "neck"];

/** Joints whose ring drag hands overflow to their parents (the head only for now). */
export function chainFor(id: UltimateJointId): readonly UltimateJointId[] | null {
  return id === "head" ? HEAD_CHAIN : null;
}

const toRadians = (degrees: number) => degrees * Math.PI / 180;

/** Room left on one axis in the direction of `sign`, in radians, never negative. */
function room(id: UltimateJointId, axis: Axis, value: number, sign: 1 | -1) {
  const [min, max] = ULTIMATE_JOINT_LIMITS[id][axis];
  return Math.max(0, sign > 0 ? toRadians(max) - value : value - toRadians(min));
}

/**
 * Turn `chain[0]` by `delta` radians on one Euler axis, handing whatever its
 * limit cannot take to the parents in order, each within its own remaining
 * range. Always pass the rotations from the start of the drag, not the last
 * result: the output is then a continuous function of `delta`, so pointer
 * events never accumulate error, dragging back unwinds the parents first
 * (last in, first out) and `delta = 0` returns the start pose exactly.
 *
 * - The dragged joint gives exactly today's single-joint result
 *   (`clampUltimateRotation` on start + delta), including the snap of a joint
 *   that was already outside its range.
 * - A parent changes only on `axis`; its other axes are kept as they are.
 *   A parent already past its limit has no room and stays put.
 * - The total turn is capped by the sum of the remaining ranges.
 *
 * Returns the new rotation of every chain joint (unchanged ones included, so a
 * caller can write them all back when the drag unwinds).
 */
export function distributeChainRotation(
  chain: readonly UltimateJointId[],
  start: Partial<Record<UltimateJointId, readonly [number, number, number]>>,
  axis: Axis,
  delta: number,
): Record<string, Vec3> {
  if (!Number.isFinite(delta)) throw new Error("Non-finite rotation delta");
  const [first, ...parents] = chain;
  const base = (id: UltimateJointId): Vec3 => [...(start[id] ?? [0, 0, 0])] as Vec3;
  const result: Record<string, Vec3> = {};
  const head = base(first);
  const turned: Vec3 = [...head];
  turned[axis] += delta;
  result[first] = clampUltimateRotation(first, turned);
  if (delta === 0) {
    for (const id of parents) result[id] = base(id);
    return result;
  }
  const sign = delta > 0 ? 1 : -1;
  let rest = Math.abs(delta) - Math.min(Math.abs(delta), room(first, axis, head[axis], sign));
  for (const id of parents) {
    const rotation = base(id);
    const taken = Math.min(rest, room(id, axis, rotation[axis], sign));
    rotation[axis] += sign * taken;
    rest -= taken;
    result[id] = rotation;
  }
  return result;
}
