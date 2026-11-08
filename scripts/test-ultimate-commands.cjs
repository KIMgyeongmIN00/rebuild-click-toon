/* eslint-disable @typescript-eslint/no-require-imports -- Compile TypeScript for node:test. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
const THREE = require("three");

require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
};
const { applySquat, clampFigureScale, groundRootOffset, solveSquat } = require("../lib/pose/ultimate-rig-commands.ts");
const { createUltimateRigPose } = require("../lib/pose/ultimate-rig.ts");
const { ULTIMATE_JOINT_LIMITS } = require("../lib/pose/ultimate-rig-limits.ts");
const geometry = { upperLeg: 1.90944045, lowerLeg: Math.hypot(2.01092914, 0.11354587), lowerRestPitch: Math.atan2(0.11354587, 2.01092914) };

test("scale validates and reports clamping", () => {
  assert.deepEqual(clampFigureScale(3), { requested: 3, applied: 2, limited: true });
  assert.deepEqual(clampFigureScale(1), { requested: 1, applied: 1, limited: false });
  assert.throws(() => clampFigureScale(NaN));
});

test("ground aligns lowest supplied point, not omitted geometry", () => {
  assert.equal(groundRootOffset([0.3, -0.1], 0), 0.1);
  assert.equal(groundRootOffset([0.3, 0.2], 0), -0.2);
  assert.throws(() => groundRootOffset([]));
  assert.throws(() => groundRootOffset([Infinity]));
});

test("squat preserves ankle local horizontal coordinate, foot pitch, and joint limits", () => {
  for (const depth of [0, 0.1, 0.5, 1]) {
    const result = solveSquat(depth, geometry);
    const hip = result.joints.hip_l[0], knee = result.joints.knee_l[0], ankle = result.joints.ankle_l[0];
    assert.ok(Math.abs(hip + knee + ankle) < 1e-9);
    const z = -geometry.upperLeg * Math.sin(hip) - geometry.lowerLeg * Math.sin(hip + knee + geometry.lowerRestPitch);
    assert.ok(Math.abs(z + geometry.lowerLeg * Math.sin(geometry.lowerRestPitch)) < 1e-9);
    assert.ok(result.hipDrop >= -1e-9);
    for (const [joint, value] of Object.entries(result.joints)) {
      assert.ok(value[0] >= ULTIMATE_JOINT_LIMITS[joint][0][0] * Math.PI / 180 - 1e-9);
      assert.ok(value[0] <= ULTIMATE_JOINT_LIMITS[joint][0][1] * Math.PI / 180 + 1e-9);
    }
  }
  assert.ok(solveSquat(1, geometry).hipDrop > solveSquat(0.5, geometry).hipDrop);
});

test("squat reports clamp and replaces only leg joints immutably", () => {
  const pose = createUltimateRigPose();
  pose.joints.head = [0.1, 0, 0];
  pose.joints.hip_l = [0.2, 0.1, 0.1];
  const result = applySquat(pose, 2, geometry);
  assert.equal(result.applied, 1);
  assert.equal(result.limited, true);
  assert.deepEqual(result.pose.joints.head, [0.1, 0, 0]);
  assert.deepEqual(pose.joints.hip_l, [0.2, 0.1, 0.1]);
  assert.notDeepEqual(result.pose.joints.hip_l, pose.joints.hip_l);
  assert.throws(() => solveSquat(0.5, { ...geometry, upperLeg: 0 }));
});

test("real GLB rest bone transforms keep ankles stationary after pelvis translation", () => {
  const buffer = fs.readFileSync("public/models/ultimate-bony.glb");
  const gltf = JSON.parse(buffer.subarray(20, 20 + buffer.readUInt32LE(12)).toString());
  const nodes = gltf.nodes.map((node) => {
    const object = new THREE.Object3D();
    object.name = node.name;
    object.position.fromArray(node.translation ?? [0, 0, 0]);
    object.quaternion.fromArray(node.rotation ?? [0, 0, 0, 1]);
    object.scale.fromArray(node.scale ?? [1, 1, 1]);
    return object;
  });
  gltf.nodes.forEach((node, index) => (node.children ?? []).forEach((child) => nodes[index].add(nodes[child])));
  const find = (name) => nodes.find((node) => node.name === name);
  const root = find("Root");
  root.updateMatrixWorld(true);
  const original = ["LeftFoot", "RightFoot"].map((name) => find(name).getWorldPosition(new THREE.Vector3()));
  const lower = find("LeftFoot").position;
  const upper = find("LeftLowerLeg").position;
  const result = solveSquat(1, { upperLeg: upper.length(), lowerLeg: lower.length(), lowerRestPitch: Math.atan2(-lower.z, -lower.y) });
  for (const side of ["Left", "Right"]) {
    const id = side === "Left" ? "l" : "r";
    find(`${side}UpperLeg`).rotation.set(...result.joints[`hip_${id}`]);
    find(`${side}LowerLeg`).rotation.set(...result.joints[`knee_${id}`]);
    find(`${side}Foot`).rotation.set(...result.joints[`ankle_${id}`]);
  }
  root.position.y -= result.hipDrop;
  root.updateMatrixWorld(true);
  ["LeftFoot", "RightFoot"].forEach((name, i) => {
    const moved = find(name).getWorldPosition(new THREE.Vector3());
    assert.ok(moved.distanceTo(original[i]) < 0.0005, `${name} moved ${moved.distanceTo(original[i])}`);
  });
});
