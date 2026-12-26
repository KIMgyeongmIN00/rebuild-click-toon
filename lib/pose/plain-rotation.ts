import { parentJoint, type Vec3 } from "./ultimate-rig-data-map";
import type { UltimateJointId, UltimateRigPose } from "./ultimate-rig";

/**
 * The few rotations the pose icons need, without three.js: the home page draws
 * icons but no 3D, and three's core alone is about 100 KB compressed.
 * Same results as three's Quaternion (scripts/test-plain-rotation.cjs).
 */
export type Quat = readonly [x: number, y: number, z: number, w: number];

/** Local rotation from XYZ Euler angles in radians. */
function fromEuler([x = 0, y = 0, z = 0]: readonly number[] = []): Quat {
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
}

/** a then applied after b: (a * b) rotates by b first. */
function multiply([ax, ay, az, aw]: Quat, [bx, by, bz, bw]: Quat): Quat {
  return [
    ax * bw + aw * bx + ay * bz - az * by,
    ay * bw + aw * by + az * bx - ax * bz,
    az * bw + aw * bz + ax * by - ay * bx,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

/** Orientation of a joint in the figure frame (the root's parent). */
export function jointRotation(joints: UltimateRigPose["joints"], id: UltimateJointId): Quat {
  let result: Quat = [0, 0, 0, 1];
  for (let current: UltimateJointId | null = id; current; current = parentJoint(current)) result = multiply(fromEuler(joints[current]), result);
  return result;
}

export function rotate([vx, vy, vz]: Readonly<Vec3>, [qx, qy, qz, qw]: Quat): Vec3 {
  const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
  return [vx + qw * tx + qy * tz - qz * ty, vy + qw * ty + qz * tx - qx * tz, vz + qw * tz + qx * ty - qy * tx];
}

/** base + direction * length. */
export const along = (base: Readonly<Vec3>, direction: Readonly<Vec3>, length: number): Vec3 =>
  [base[0] + direction[0] * length, base[1] + direction[1] * length, base[2] + direction[2] * length];

export function normalize([x, y, z]: Readonly<Vec3>): Vec3 {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}
