/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript directly in node:test. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
const THREE = require("three");
require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 } }).outputText, filename);
};
const { solveUltimateLimbIk } = require("../lib/pose/ultimate-rig-ik.ts");
const { ULTIMATE_JOINTS } = require("../lib/pose/ultimate-rig.ts");
const { ULTIMATE_JOINT_LIMITS } = require("../lib/pose/ultimate-rig-limits.ts");
const raw = fs.readFileSync("public/models/ultimate-bony.glb");
const gltf = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)).toString());
// Construct the real asset's complete hierarchy and transforms, without loading
// texture/mesh data; bone world transforms match the actual GLB scene.
function makeRig() {
  const nodes = gltf.nodes.map((node) => {
    const object = new THREE.Object3D();
    object.name = node.name ?? "";
    if (node.translation) object.position.fromArray(node.translation);
    if (node.rotation) object.quaternion.fromArray(node.rotation);
    if (node.scale) object.scale.fromArray(node.scale);
    if (node.matrix) { object.matrix.fromArray(node.matrix); object.matrix.decompose(object.position, object.quaternion, object.scale); }
    return object;
  });
  gltf.nodes.forEach((node, index) => (node.children ?? []).forEach((child) => nodes[index].add(nodes[child])));
  const scene = new THREE.Group();
  for (const index of gltf.scenes[gltf.scene ?? 0].nodes) scene.add(nodes[index]);
  scene.position.set(0.2, 0.3, -0.1);
  scene.scale.setScalar(0.01);
  scene.updateMatrixWorld(true);
  return scene;
}
const names = { wrist_l: ["shoulder_l", "elbow_l"], wrist_r: ["shoulder_r", "elbow_r"], ankle_l: ["hip_l", "knee_l"], ankle_r: ["hip_r", "knee_r"] };
for (const effector of Object.keys(names)) {
  test(`${effector} solves a target from the actual GLB joint hierarchy`, () => {
    const scene = makeRig();
    const [upperId, lowerId] = names[effector];
    const upper = scene.getObjectByName(ULTIMATE_JOINTS[upperId].node);
    const lower = scene.getObjectByName(ULTIMATE_JOINTS[lowerId].node);
    const end = scene.getObjectByName(ULTIMATE_JOINTS[effector].node);
    if (effector.startsWith("wrist")) {
      upper.rotation.z = effector.endsWith("_l") ? -0.35 : 0.35;
      lower.rotation.y = effector.endsWith("_l") ? -0.5 : 0.5;
    } else { upper.rotation.x = -0.3; lower.rotation.x = 0.6; }
    scene.updateMatrixWorld(true);
    const target = end.getWorldPosition(new THREE.Vector3());
    upper.rotation.set(0, 0, 0); lower.rotation.set(0, 0, 0);
    const result = solveUltimateLimbIk(scene, effector, target, 0.02);
    assert.equal(result.reached, true, `residual ${result.distance}`);
    assert.ok(result.distance <= 0.02);
    for (const id of [upperId, lowerId]) result.rotations[id].forEach((angle, axis) => {
      const [min, max] = ULTIMATE_JOINT_LIMITS[id][axis];
      assert.ok(angle >= min * Math.PI / 180 - 1e-9 && angle <= max * Math.PI / 180 + 1e-9);
    });
  });
}
test("unreachable target is reported and another rig is unaffected", () => {
  const scene = makeRig();
  const other = makeRig();
  const before = other.getObjectByName("LeftUpperArm").rotation.clone();
  const result = solveUltimateLimbIk(scene, "wrist_l", new THREE.Vector3(100, 100, 100));
  assert.equal(result.reached, false);
  assert.ok(result.distance > 1);
  assert.deepEqual(other.getObjectByName("LeftUpperArm").rotation.toArray(), before.toArray());
});

test("disabling IK limits preserves an existing out-of-range knee pose", () => {
  const unrestricted = makeRig();
  const constrained = makeRig();
  const targetFor = (scene) => {
    const knee = scene.getObjectByName(ULTIMATE_JOINTS.knee_l.node);
    knee.rotation.z = 0.8; // This axis is locked when joint limits are enabled.
    scene.updateMatrixWorld(true);
    return scene.getObjectByName(ULTIMATE_JOINTS.ankle_l.node).getWorldPosition(new THREE.Vector3());
  };
  const unrestrictedTarget = targetFor(unrestricted);
  const constrainedTarget = targetFor(constrained);
  const free = solveUltimateLimbIk(unrestricted, "ankle_l", unrestrictedTarget, 0.001, false);
  const limited = solveUltimateLimbIk(constrained, "ankle_l", constrainedTarget, 0.001, true);
  assert.equal(free.reached, true);
  assert.ok(Math.abs(free.rotations.knee_l[2] - 0.8) < 1e-9);
  assert.equal(limited.rotations.knee_l[2], 0);
});
