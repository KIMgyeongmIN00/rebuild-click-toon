/**
 * W mode's world-axis arrows (개발 전달 v1.1 §5): dragging an arrow moves the joint along that one
 * world axis. The pointer's ray rarely meets the axis line, so the joint goes to the point of the
 * axis nearest the ray. World units; vectors as [x, y, z].
 */
type Vec = readonly [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Distance along the axis (from `axisOrigin`, in `axisDirection` units) of its point nearest the
 * ray. Null when the axis points along the view (the arrow is seen end-on and cannot be dragged).
 */
export function axisParameter(rayOrigin: Vec, rayDirection: Vec, axisOrigin: Vec, axisDirection: Vec): number | null {
  const a = dot(axisDirection, axisDirection);
  const b = dot(axisDirection, rayDirection);
  const c = dot(rayDirection, rayDirection);
  const w: Vec = [axisOrigin[0] - rayOrigin[0], axisOrigin[1] - rayOrigin[1], axisOrigin[2] - rayOrigin[2]];
  const d = dot(axisDirection, w);
  const e = dot(rayDirection, w);
  const denominator = a * c - b * b;
  // Nearly parallel (within about 3°): the nearest point runs off to infinity.
  if (!(a > 0 && c > 0) || denominator < 1e-3 * a * c) return null;
  return (b * e - c * d) / denominator;
}

/** Distance in pixels from a point to a segment (an arrow on screen). */
export function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
