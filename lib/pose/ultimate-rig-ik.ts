import { Object3D, Vector3 } from "three";
import { ULTIMATE_JOINTS, type UltimateJointId } from "./ultimate-rig";
import { ULTIMATE_JOINT_LIMITS, clampUltimateRotation } from "./ultimate-rig-limits";

export type UltimateEffector = "wrist_l" | "wrist_r" | "ankle_l" | "ankle_r";
const CHAINS: Record<UltimateEffector, readonly [UltimateJointId, UltimateJointId]> = {
  wrist_l: ["shoulder_l", "elbow_l"], wrist_r: ["shoulder_r", "elbow_r"],
  ankle_l: ["hip_l", "knee_l"], ankle_r: ["hip_r", "knee_r"],
};

/**
 * Experimental bounded coordinate-descent IK in world space. Mutates only the
 * two named bones on the supplied scene; pass an isolated skeleton clone.
 * Angles are evaluated through actual forward kinematics (including parents,
 * rotation order, object position and scale). The returned residual is the
 * authoritative result; neither collision nor contact is solved here.
 */
export function solveUltimateLimbIk(scene: Object3D, effector: UltimateEffector, target: Vector3, tolerance = 0.01, enforceLimits = true) {
  if (![target.x, target.y, target.z, tolerance].every(Number.isFinite) || tolerance <= 0) throw new RangeError("Invalid IK target or tolerance");
  const ids = CHAINS[effector];
  if (!ids) throw new RangeError("Unsupported IK effector");
  const bones = ids.map((id) => scene.getObjectByName(ULTIMATE_JOINTS[id].node));
  const end = scene.getObjectByName(ULTIMATE_JOINTS[effector].node);
  if (!bones[0] || !bones[1] || !end) throw new Error("Ultimate rig limb bones are missing");
  const [upper, lower] = bones as [Object3D, Object3D];
  // Start and finish inside the exact same rotation bounds used by the UI.
  if (enforceLimits) for (const [index, bone] of [upper, lower].entries()) {
    const r = clampUltimateRotation(ids[index], [bone.rotation.x, bone.rotation.y, bone.rotation.z]);
    bone.rotation.set(...r, "XYZ");
  }
  const point = new Vector3();
  function distanceSquared() {
    scene.updateWorldMatrix(true, true);
    return end!.getWorldPosition(point).distanceToSquared(target);
  }
  let best = distanceSquared();
  // Coarse-to-fine search escapes the straight-limb derivative singularity.
  // Each candidate is constrained before evaluation and only an improving
  // candidate is kept, so impossible targets converge to a bounded best fit.
  for (const step of [0.6, 0.3, 0.15, 0.075, 0.0375, 0.01875, 0.009375]) {
    for (let pass = 0; pass < 5 && best > tolerance * tolerance; pass++) {
      let improved = false;
      for (const boneIndex of [1, 0]) {
        const bone = boneIndex === 0 ? upper : lower;
        const limits = ULTIMATE_JOINT_LIMITS[ids[boneIndex]];
        for (const axis of ["x", "y", "z"] as const) {
          const axisIndex = axis === "x" ? 0 : axis === "y" ? 1 : 2;
          const [min, max] = limits[axisIndex].map((degrees) => degrees * Math.PI / 180);
          if (enforceLimits && min === max) continue;
          const original = bone.rotation[axis];
          let chosen = original;
          for (const delta of [-step, step]) {
            bone.rotation[axis] = enforceLimits ? Math.max(min, Math.min(max, original + delta)) : original + delta;
            const score = distanceSquared();
            if (score + 1e-14 < best) { best = score; chosen = bone.rotation[axis]; }
          }
          bone.rotation[axis] = chosen;
          if (chosen !== original) improved = true;
        }
      }
      if (!improved) break;
    }
  }
  best = distanceSquared();
  return {
    rotations: Object.fromEntries(ids.map((id, index) => {
      const r = (index === 0 ? upper : lower).rotation;
      return [id, [r.x, r.y, r.z] as [number, number, number]];
    })) as Partial<Record<UltimateJointId, [number, number, number]>>,
    reached: best <= tolerance * tolerance,
    distance: Math.sqrt(best),
  };
}
