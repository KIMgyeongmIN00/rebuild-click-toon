/** Geometric helpers for approximate body-part collision proxies, in world units.
 * These functions do not detect skinned-triangle collisions or solve IK. Capsule
 * placement, joint adjacency exclusions and permitted contacts are caller policy.
 */
export type Vec3 = readonly [number, number, number];
export type Capsule = { a: Vec3; b: Vec3; radius: number };
type MutableVec3 = [number, number, number];
const EPS = 1e-9;
const add = (a: Vec3, b: Vec3): MutableVec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): MutableVec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Vec3, s: number): MutableVec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec3) => Math.sqrt(dot(a, a));
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
function checkVector(v: Vec3) {
  if (v.length !== 3 || !v.every(Number.isFinite)) throw new Error("Expected finite 3D vector");
}
function checkCapsule(c: Capsule) {
  checkVector(c.a); checkVector(c.b);
  if (!Number.isFinite(c.radius) || c.radius < 0) throw new Error("Expected nonnegative finite radius");
}

/** Closest points between finite segments, including point/sphere degeneracies. */
export function closestSegmentPoints(a: Vec3, b: Vec3, c: Vec3, d: Vec3) {
  [a, b, c, d].forEach(checkVector);
  const u = sub(b, a), v = sub(d, c), w = sub(a, c);
  const uu = dot(u, u), vv = dot(v, v), uv = dot(u, v), uw = dot(u, w), vw = dot(v, w);
  let s = 0, t = 0;
  if (uu <= EPS && vv <= EPS) { /* both are points */ }
  else if (uu <= EPS) t = clamp01(vw / vv);
  else if (vv <= EPS) s = clamp01(-uw / uu);
  else {
    const denom = uu * vv - uv * uv;
    s = denom > EPS * uu * vv ? clamp01((uv * vw - uw * vv) / denom) : 0;
    t = (uv * s + vw) / vv;
    if (t < 0) { t = 0; s = clamp01(-uw / uu); }
    else if (t > 1) { t = 1; s = clamp01((uv - uw) / uu); }
  }
  const first = add(a, mul(u, s)), second = add(c, mul(v, t));
  return { first, second, distance: norm(sub(first, second)) };
}

/** Positive = separated, zero = tangent, negative = proxy penetration. */
export function capsuleClearance(first: Capsule, second: Capsule): number {
  checkCapsule(first); checkCapsule(second);
  return closestSegmentPoints(first.a, first.b, second.a, second.b).distance - first.radius - second.radius;
}

export function findCapsuleOverlaps(capsules: readonly Capsule[], ignoredPairs: readonly (readonly [number, number])[] = []) {
  const ignored = new Set(ignoredPairs.map(([a, b]) => `${Math.min(a, b)}:${Math.max(a, b)}`));
  const overlaps: { first: number; second: number; penetration: number }[] = [];
  for (let i = 0; i < capsules.length; i++) for (let j = i + 1; j < capsules.length; j++) {
    if (ignored.has(`${i}:${j}`)) continue;
    const clearance = capsuleClearance(capsules[i], capsules[j]);
    if (clearance < 0) overlaps.push({ first: i, second: j, penetration: -clearance });
  }
  return overlaps;
}

/** Center target for a spherical contact proxy tangent to a capsule.
 * The direction is taken from the closest capsule axis point to the current
 * center. An optional approach direction resolves coincident axis positions.
 * Reaching this target is not guaranteed: joint limits and other collisions
 * must be checked by the IK/scene solver.
 */
export function sphereCapsuleContactTarget(center: Vec3, radius: number, target: Capsule, fallback: Vec3 = [1, 0, 0]) {
  checkVector(center); checkVector(fallback); checkCapsule(target);
  if (!Number.isFinite(radius) || radius < 0) throw new Error("Expected nonnegative finite radius");
  const closest = closestSegmentPoints(target.a, target.b, center, center).first;
  let direction = sub(center, closest), length = norm(direction);
  if (length <= EPS) {
    if (norm(fallback) <= EPS) return { ok: false as const, reason: "undefined-approach-direction" as const };
    const axis = sub(target.b, target.a), axisSquared = dot(axis, axis);
    direction = axisSquared > EPS ? sub(fallback, mul(axis, dot(fallback, axis) / axisSquared)) : [...fallback];
    if (norm(direction) <= EPS) {
      const basis: Vec3 = Math.abs(axis[0]) < Math.abs(axis[1]) ? [1, 0, 0] : [0, 1, 0];
      direction = sub(basis, mul(axis, dot(basis, axis) / axisSquared));
    }
    length = norm(direction);
  }
  if (length <= EPS) return { ok: false as const, reason: "undefined-approach-direction" as const };
  return { ok: true as const, center: add(closest, mul(direction, (target.radius + radius) / length)), axisPoint: closest };
}

/** Conservatively translate one rigid capsule against stationary proxy capsules.
 * Advancement is bounded by the minimum exact proxy clearance, so it cannot
 * tunnel through static capsules. This does NOT cover articulated deformation,
 * animated obstacles, actual skinned meshes, or constraints on joints.
 * Returns the last verified fraction if contact or iteration exhaustion occurs.
 */
export function clampCapsuleTranslation(moving: Capsule, delta: Vec3, obstacles: readonly Capsule[], maxIterations = 128) {
  checkCapsule(moving); checkVector(delta); obstacles.forEach(checkCapsule);
  if (!Number.isInteger(maxIterations) || maxIterations < 1) throw new Error("Expected positive iteration count");
  const length = norm(delta);
  const result = (fraction: number, status: "clear" | "contact" | "initial-overlap" | "iteration-limit") => ({
    translation: mul(delta, fraction), fraction, status,
  });
  const clearanceAt = (fraction: number) => {
    const shift = mul(delta, fraction);
    const translated = { ...moving, a: add(moving.a, shift), b: add(moving.b, shift) };
    return obstacles.reduce((minimum, obstacle) => Math.min(minimum, capsuleClearance(translated, obstacle)), Infinity);
  };
  let clearance = clearanceAt(0);
  if (clearance < -EPS) return result(0, "initial-overlap");
  if (length <= EPS || obstacles.length === 0) return result(1, "clear");
  let fraction = 0;
  for (let i = 0; i < maxIterations; i++) {
    if (clearance <= EPS) return result(fraction, "contact");
    const next = Math.min(1, fraction + clearance / length * 0.9);
    if (next === fraction) return result(fraction, "iteration-limit");
    fraction = next;
    clearance = clearanceAt(fraction);
    if (fraction === 1) return result(1, "clear");
  }
  return result(fraction, "iteration-limit");
}
