/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
const THREE = require("three");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 } }).outputText, filename);
const { mediapipeToUltimatePose } = require("../lib/pose/mediapipe-ultimate-pose.ts");
const { createUltimateRigPose } = require("../lib/pose/ultimate-rig.ts");
const raw = fs.readFileSync("public/models/ultimate-bony.glb");
const gltf = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)).toString());
function rig() {
  const nodes = gltf.nodes.map((n) => {
    const o = new THREE.Object3D(); o.name = n.name ?? "";
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    if (n.matrix) { o.matrix.fromArray(n.matrix); o.matrix.decompose(o.position, o.quaternion, o.scale); }
    return o;
  });
  gltf.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => nodes[i].add(nodes[c])));
  const scene = new THREE.Group();
  for (const i of gltf.scenes[gltf.scene ?? 0].nodes) scene.add(nodes[i]);
  scene.updateWorldMatrix(true, true); return scene;
}
const names = { 11: "LeftUpperArm", 12: "RightUpperArm", 13: "LeftLowerArm", 14: "RightLowerArm", 15: "LeftHand", 16: "RightHand", 23: "LeftUpperLeg", 24: "RightUpperLeg", 25: "LeftLowerLeg", 26: "RightLowerLeg", 27: "LeftFoot", 28: "RightFoot" };
function landmarks(scene, rotate = new THREE.Quaternion()) {
  const out = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }));
  for (const [i, name] of Object.entries(names)) {
    const p = scene.getObjectByName(name).getWorldPosition(new THREE.Vector3()).applyQuaternion(rotate);
    out[i] = { x: p.x, y: p.y, z: p.z, visibility: 1 };
  }
  return out;
}
const thresholds = { minimumVisibility: 0.7, maxDirectionErrorRadians: 0.1 };
test("real GLB rest pose and rotated provider coordinates preserve four limb directions", () => {
  const scene = rig();
  const points = landmarks(scene, new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, -0.4, 0.1)));
  const result = mediapipeToUltimatePose({ scene, pose: createUltimateRigPose(), worldLandmarks: points, ...thresholds });
  assert.deepEqual(result.rejected, []);
  assert.equal(result.accepted.length, 4);
  for (const rotation of Object.values(result.pose.joints)) assert.ok(rotation.every((n) => Math.abs(n) < 1e-5));
});
test("occlusion preserves the complete affected limb, while input scene and pose remain unchanged", () => {
  const scene = rig(), points = landmarks(scene), pose = createUltimateRigPose();
  pose.joints.elbow_l = [0, -0.2, 0];
  points[13].visibility = 0.1;
  const result = mediapipeToUltimatePose({ scene, pose, worldLandmarks: points, ...thresholds });
  assert.deepEqual(result.pose.joints.elbow_l, [0, -0.2, 0]);
  assert.equal(result.pose.joints.shoulder_l, undefined);
  assert.ok(result.rejected.some((entry) => entry.limb === "leftArm" && entry.reason === "missing-or-low-visibility"));
  assert.equal(scene.getObjectByName("LeftLowerArm").rotation.y, 0);
  assert.deepEqual(pose.joints, { elbow_l: [0, -0.2, 0] });
});
test("missing torso confidence and invalid thresholds fail closed", () => {
  const scene = rig(), points = landmarks(scene), pose = createUltimateRigPose();
  delete points[11].visibility;
  const result = mediapipeToUltimatePose({ scene, pose, worldLandmarks: points, ...thresholds });
  assert.equal(result.accepted.length, 0);
  assert.equal(result.rejected.length, 4);
  assert.deepEqual(result.pose, pose);
  assert.throws(() => mediapipeToUltimatePose({ scene, pose, worldLandmarks: points, ...thresholds, minimumVisibility: NaN }));
});
test("zero-length or antiparallel limb segments are rejected without modifying the pose", () => {
  const scene = rig(), points = landmarks(scene), pose = createUltimateRigPose();
  points[13] = { ...points[11] };
  const result = mediapipeToUltimatePose({ scene, pose, worldLandmarks: points, ...thresholds });
  assert.ok(result.rejected.some((entry) => entry.limb === "leftArm" && entry.reason === "degenerate-limb"));
  assert.equal(result.pose.joints.shoulder_l, undefined);
});
test("a bent arm and leg from the real GLB produce matching segment directions", () => {
  const reference = rig();
  reference.getObjectByName("LeftUpperArm").rotation.z = -0.35;
  reference.getObjectByName("LeftLowerArm").rotation.y = -0.55;
  reference.getObjectByName("LeftUpperLeg").rotation.x = -0.3;
  reference.getObjectByName("LeftLowerLeg").rotation.x = 0.6;
  reference.updateWorldMatrix(true, true);
  const scene = rig();
  const result = mediapipeToUltimatePose({ scene, pose: createUltimateRigPose(), worldLandmarks: landmarks(reference), ...thresholds });
  assert.ok(result.accepted.includes("leftArm"), JSON.stringify(result.rejected));
  assert.ok(result.accepted.includes("leftLeg"), JSON.stringify(result.rejected));
  for (const id of ["shoulder_l", "elbow_l", "hip_l", "knee_l"]) assert.ok(result.pose.joints[id]);
});
