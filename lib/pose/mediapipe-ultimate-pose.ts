import { Euler, Object3D, Quaternion, Vector3 } from "three";
import { parseUltimateRigPose, ULTIMATE_JOINTS, type UltimateJointId, type UltimateRigPose } from "./ultimate-rig";
import { clampUltimateRotation } from "./ultimate-rig-limits";

/** MediaPipe Pose Landmarker world coordinates, in the original provider axes.
 * Visibility must be supplied by the corresponding image landmark. This is a
 * body-relative approximation, not reconstruction of camera yaw or twist. */
export type WorldLandmark = { x: number; y: number; z: number; visibility?: number };
type Limb = "leftArm" | "rightArm" | "leftLeg" | "rightLeg";
type Basis = [Vector3, Vector3, Vector3];
const chains: Record<Limb, { points: [number, number, number]; joints: [UltimateJointId, UltimateJointId, UltimateJointId] }> = {
  leftArm: { points: [11, 13, 15], joints: ["shoulder_l", "elbow_l", "wrist_l"] },
  rightArm: { points: [12, 14, 16], joints: ["shoulder_r", "elbow_r", "wrist_r"] },
  leftLeg: { points: [23, 25, 27], joints: ["hip_l", "knee_l", "ankle_l"] },
  rightLeg: { points: [24, 26, 28], joints: ["hip_r", "knee_r", "ankle_r"] },
};
const epsilon = 1e-6;

function basis(left: Vector3, right: Vector3, upper: Vector3, lower: Vector3): Basis | null {
  const y = upper.clone().sub(lower);
  if (y.lengthSq() < epsilon * epsilon) return null;
  y.normalize();
  const x = left.clone().sub(right).addScaledVector(y, -left.clone().sub(right).dot(y));
  if (x.lengthSq() < epsilon * epsilon) return null;
  x.normalize();
  return [x, y, x.clone().cross(y).normalize()];
}

/** The source is never mutated. The clone must contain the real Ultimate GLB
 * hierarchy. Thresholds are explicit because image-quality calibration is not
 * established. Failures preserve both joints in the affected chain. */
export function mediapipeToUltimatePose(input: {
  scene: Object3D;
  pose: UltimateRigPose;
  worldLandmarks: readonly WorldLandmark[];
  minimumVisibility: number;
  maxDirectionErrorRadians: number;
}): { pose: UltimateRigPose; accepted: Limb[]; rejected: { limb: Limb; reason: string }[] } {
  const pose = parseUltimateRigPose(input.pose);
  const { minimumVisibility: visibility, maxDirectionErrorRadians: error } = input;
  if (!Number.isFinite(visibility) || visibility < 0 || visibility > 1 || !Number.isFinite(error) || error <= 0 || error >= Math.PI / 2) throw new RangeError("Invalid conversion thresholds");
  const scene = input.scene.clone(true);
  const node = (id: UltimateJointId) => {
    const object = scene.getObjectByName(ULTIMATE_JOINTS[id].node);
    if (!object) throw new Error(`Ultimate rig missing ${id}`);
    return object;
  };
  for (const id of Object.keys(ULTIMATE_JOINTS) as UltimateJointId[]) {
    const object = node(id);
    object.rotation.set(...(pose.joints[id] ?? [0, 0, 0]), "XYZ");
  }
  scene.updateWorldMatrix(true, true);
  const world = (id: UltimateJointId) => node(id).getWorldPosition(new Vector3());
  const point = (index: number): Vector3 | null => {
    const p = input.worldLandmarks[index];
    if (!p || ![p.x, p.y, p.z, p.visibility].every((v) => typeof v === "number" && Number.isFinite(v)) || p.visibility! < visibility || p.visibility! > 1) return null;
    return new Vector3(p.x, p.y, p.z);
  };
  const [ls, rs, lh, rh] = [11, 12, 23, 24].map(point);
  const accepted: Limb[] = [];
  const rejected: { limb: Limb; reason: string }[] = [];
  const output = { ...pose, joints: { ...pose.joints } };
  const targetBasis = basis(world("shoulder_l"), world("shoulder_r"), world("shoulder_l").add(world("shoulder_r")).multiplyScalar(0.5), world("hip_l").add(world("hip_r")).multiplyScalar(0.5));
  const sourceBasis = ls && rs && lh && rh ? basis(ls, rs, ls.clone().add(rs).multiplyScalar(0.5), lh.clone().add(rh).multiplyScalar(0.5)) : null;
  if (!sourceBasis || !targetBasis) return { pose: output, accepted, rejected: (Object.keys(chains) as Limb[]).map((limb) => ({ limb, reason: "missing-or-degenerate-torso" })) };
  const convert = (v: Vector3) => new Vector3().addScaledVector(targetBasis[0], v.dot(sourceBasis[0])).addScaledVector(targetBasis[1], v.dot(sourceBasis[1])).addScaledVector(targetBasis[2], v.dot(sourceBasis[2])).normalize();
  for (const limb of Object.keys(chains) as Limb[]) {
    const { points, joints } = chains[limb];
    const [a, b, c] = points.map(point);
    if (!a || !b || !c) { rejected.push({ limb, reason: "missing-or-low-visibility" }); continue; }
    const upperDirection = b.clone().sub(a), lowerDirection = c.clone().sub(b);
    if (upperDirection.lengthSq() < epsilon ** 2 || lowerDirection.lengthSq() < epsilon ** 2) { rejected.push({ limb, reason: "degenerate-limb" }); continue; }
    const desired = [convert(upperDirection), convert(lowerDirection)];
    const originals = [node(joints[0]).quaternion.clone(), node(joints[1]).quaternion.clone()];
    let invalid = false;
    for (let i = 0; i < 2; i++) {
      scene.updateWorldMatrix(true, true);
      const bone = node(joints[i]);
      const current = world(joints[i + 1]).sub(world(joints[i]));
      if (current.lengthSq() < epsilon ** 2) { invalid = true; break; }
      current.normalize();
      // An antiparallel direction does not identify a unique swing axis.
      if (current.dot(desired[i]) < -0.9999) { invalid = true; break; }
      const swing = new Quaternion().setFromUnitVectors(current, desired[i]);
      const worldTarget = swing.multiply(bone.getWorldQuaternion(new Quaternion()));
      const parentWorld = bone.parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
      const localTarget = parentWorld.invert().multiply(worldTarget).normalize();
      const euler = new Euler().setFromQuaternion(localTarget, "XYZ");
      const limited = clampUltimateRotation(joints[i], [euler.x, euler.y, euler.z]);
      bone.rotation.set(...limited, "XYZ");
    }
    scene.updateWorldMatrix(true, true);
    for (let i = 0; i < 2 && !invalid; i++) {
      const actual = world(joints[i + 1]).sub(world(joints[i])).normalize();
      if (!Number.isFinite(actual.x) || actual.angleTo(desired[i]) > error) invalid = true;
    }
    if (invalid) {
      node(joints[0]).quaternion.copy(originals[0]); node(joints[1]).quaternion.copy(originals[1]);
      scene.updateWorldMatrix(true, true);
      rejected.push({ limb, reason: "ambiguous-or-outside-joint-limits" });
      continue;
    }
    for (const id of joints.slice(0, 2)) {
      const r = node(id).rotation;
      output.joints[id] = [r.x, r.y, r.z];
    }
    accepted.push(limb);
  }
  return { pose: output, accepted, rejected };
}
