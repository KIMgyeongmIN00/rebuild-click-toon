/** Geometric two-segment IK in a single coordinate space (normally world space).
 * This solves positions, not bone-local rotations or collisions. The caller must
 * convert directions to the rig's local rotations, clamp those rotations and
 * recompute forward kinematics before claiming the target has been reached.
 */
export type IkVector = readonly [number, number, number];
type MutableVector = [number, number, number];

const add = (a: IkVector, b: IkVector): MutableVector => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: IkVector, b: IkVector): MutableVector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: IkVector, n: number): MutableVector => [a[0] * n, a[1] * n, a[2] * n];
const dot = (a: IkVector, b: IkVector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a: IkVector) => Math.hypot(...a);
const normalize = (a: IkVector): MutableVector => mul(a, 1 / length(a));

export interface TwoBoneIkInput {
  root: IkVector;
  target: IkVector;
  upperLength: number;
  lowerLength: number;
  /** Preferred direction from root toward the knee or elbow, in the same space. */
  bendDirection: IkVector;
  /** Joint bend in radians; zero is straight, PI is folded. */
  maxBendRadians?: number;
}

export interface TwoBoneIkResult {
  joint: MutableVector;
  end: MutableVector;
  bendRadians: number;
  /** False when distance or bend angle requires clamping. Does not account for Euler limits. */
  targetReachable: boolean;
}

export function solveTwoBoneIk(input: TwoBoneIkInput): TwoBoneIkResult {
  const { root, target, upperLength: a, lowerLength: b, bendDirection } = input;
  const maxBend = input.maxBendRadians ?? Math.PI;
  if (![...root, ...target, ...bendDirection, a, b, maxBend].every(Number.isFinite)
    || a <= 0 || b <= 0 || maxBend < 0 || maxBend > Math.PI) {
    throw new RangeError("Invalid two-bone IK input");
  }

  const offset = sub(target, root);
  const requested = length(offset);
  // A direction is undefined at the root. Use a deterministic fallback; its
  // orientation is arbitrary and should not be used as a pose continuity hint.
  const direction: IkVector = requested > 1e-10 ? mul(offset, 1 / requested) : [0, -1, 0];
  const minimum = Math.sqrt(Math.max(0, a * a + b * b + 2 * a * b * Math.cos(maxBend)));
  const maximum = a + b;
  const distance = Math.min(maximum, Math.max(minimum, requested));

  let perpendicular = sub(bendDirection, mul(direction, dot(bendDirection, direction)));
  if (length(perpendicular) < 1e-10) {
    // Pick the least parallel cardinal axis to make the singular case stable.
    const axis: IkVector = Math.abs(direction[0]) <= Math.abs(direction[1]) && Math.abs(direction[0]) <= Math.abs(direction[2])
      ? [1, 0, 0] : Math.abs(direction[1]) <= Math.abs(direction[2]) ? [0, 1, 0] : [0, 0, 1];
    perpendicular = sub(axis, mul(direction, dot(axis, direction)));
  }
  const bendAxis = normalize(perpendicular);
  // Equal-length limbs folded exactly onto their root form a singular circle.
  // Pick a point on it according to the supplied preferred bend direction.
  const along = distance > 1e-10 ? (a * a - b * b + distance * distance) / (2 * distance) : 0;
  const height = Math.sqrt(Math.max(0, a * a - along * along));
  const joint = add(root, add(mul(direction, along), mul(bendAxis, height)));
  const end = add(root, mul(direction, distance));
  const bendRadians = Math.acos(Math.max(-1, Math.min(1, (distance * distance - a * a - b * b) / (2 * a * b))));
  return { joint, end, bendRadians, targetReachable: Math.abs(distance - requested) < 1e-9 };
}
