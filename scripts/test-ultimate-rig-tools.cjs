/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loader compiles the app's TS modules for node:test. */
// Mannequin panel tools: the joint list, mirror/flip/copy, reset to standing, hand shapes.
//   node --test scripts/test-ultimate-rig-tools.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
};
const { ULTIMATE_JOINTS, createUltimateRigPose, ultimateRigPoseSchema } = require("../lib/pose/ultimate-rig.ts");
const { ULTIMATE_JOINT_LIMITS } = require("../lib/pose/ultimate-rig-limits.ts");
const { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } = require("../lib/pose/ultimate-rig-presets.ts");
const { CONTROL_JOINTS, controlJoint, groupJoints, handSideOf, jointDisplayName } = require("../lib/pose/ultimate-rig-controls-map.ts");
const {
  mirrorJointId, mirrorRotation, copySide, flipPose, basePose, resetJoints,
  HAND_SHAPES, applyHandShape, gripShape, handGrip,
} = require("../lib/pose/ultimate-rig-tools.ts");

const ids = Object.keys(ULTIMATE_JOINTS);
const deg = (radians) => Math.round(radians * 180 / Math.PI * 1000) / 1000;
// -0 and 0 are the same angle (stored JSON cannot tell them apart).
const norm = (value) => JSON.parse(JSON.stringify(value));
const pose = (joints) => ({ ...createUltimateRigPose(), joints });
const withinLimits = (id, rotation) => rotation.every((value, axis) => {
  const [min, max] = ULTIMATE_JOINT_LIMITS[id][axis];
  return deg(value) >= min - 1e-6 && deg(value) <= max + 1e-6;
});

test("the panel lists every rig joint, the waist and neck joints and ring and little fingers included", () => {
  const listed = CONTROL_JOINTS.map((joint) => joint.id);
  assert.equal(new Set(listed).size, listed.length, "no joint twice");
  assert.deepEqual([...listed].sort(), [...ids].sort());
  assert.equal(listed.length, 54);
  for (const finger of ["finger3", "finger4"]) for (const side of ["l", "r"]) for (const knuckle of [1, 2, 3]) {
    assert.equal(controlJoint(`${finger}_${side}${knuckle}`)?.kind, "finger");
  }
  // Names a person reads: group · joint, and unique.
  const names = listed.map(jointDisplayName);
  assert.equal(new Set(names).size, names.length);
  assert.equal(jointDisplayName("elbow_l"), "왼팔 · 팔꿈치");
  assert.equal(jointDisplayName("finger4_r2"), "오른손 · 새끼 2");
  assert.equal(jointDisplayName("spine1"), "몸통 · 허리 2");
  assert.equal(jointDisplayName("neck1"), "몸통 · 목 2");
  // Sides are the character's own; the trunk group resets every waist and neck joint.
  assert.ok(CONTROL_JOINTS.every((joint) => joint.side === "c" ? !/_[lr]\d?$/.test(joint.id) : joint.id.includes(`_${joint.side}`)));
  assert.deepEqual(groupJoints("몸통").sort(), ["chest", "head", "neck", "neck1", "root", "spine", "spine1", "spine2"]);
  assert.equal(groupJoints("왼손").length, 15);
  assert.equal(handSideOf("elbow_r"), "r");
  assert.equal(handSideOf("thumb_l2"), "l");
  assert.equal(handSideOf("knee_l"), null);
  assert.equal(handSideOf("head"), null);
});

test("mirror swaps _l and _r and negates Y and Z", () => {
  assert.equal(mirrorJointId("shoulder_l"), "shoulder_r");
  assert.equal(mirrorJointId("finger2_r3"), "finger2_l3");
  assert.equal(mirrorJointId("thumb_l1"), "thumb_r1");
  assert.equal(mirrorJointId("chest"), "chest");
  for (const id of ids) assert.ok(ids.includes(mirrorJointId(id)), id);
  assert.deepEqual(mirrorRotation([0.1, 0.2, -0.3]), [0.1, -0.2, 0.3]);
  // The rig's limits are mirror images, so a mirrored in-range value stays in range.
  for (const id of ids) {
    const mirrored = ULTIMATE_JOINT_LIMITS[mirrorJointId(id)];
    ULTIMATE_JOINT_LIMITS[id].forEach(([min, max], axis) => {
      if (axis === 0) assert.deepEqual(mirrored[axis], [min, max], `${id} x`);
      else assert.deepEqual([...mirrored[axis]].sort((a, b) => a - b), [-max || 0, -min || 0].sort((a, b) => a - b), `${id} axis ${axis}`);
    });
  }
});

test("flip twice is the original pose, and every preset stays valid and in range when flipped", () => {
  for (const preset of ULTIMATE_RIG_PRESETS) {
    const original = ultimatePoseForPreset(preset);
    const flipped = flipPose(original);
    assert.ok(ultimateRigPoseSchema.safeParse(flipped).success, preset.id);
    for (const [id, rotation] of Object.entries(flipped.joints)) assert.ok(withinLimits(id, rotation), `${preset.id} ${id}`);
    assert.deepEqual(norm(flipPose(flipped)), norm(original), preset.id);
  }
  // The right arm's wave becomes the left arm's.
  const wave = ultimatePoseForPreset(ULTIMATE_RIG_PRESETS.find((preset) => preset.id === "wave"));
  const flipped = flipPose(wave);
  assert.deepEqual(flipped.joints.shoulder_l, mirrorRotation(wave.joints.shoulder_r));
  assert.deepEqual(flipped.joints.elbow_r, mirrorRotation(wave.joints.elbow_l));
  // Center joints mirror in place: a head turned to its left turns to its right.
  assert.deepEqual(flipPose(pose({ head: [0.1, 0.3, 0.2] })).joints.head, [0.1, -0.3, -0.2]);
  // Only the joint values change; the stored contract is untouched.
  assert.deepEqual(Object.keys(flipped).sort(), Object.keys(wave).sort());
});

test("copy one side onto the other", () => {
  const start = pose({ shoulder_l: [0, 0.4, -0.5], finger1_l2: [0, 0, -1], elbow_r: [0, 0.6, 0], knee_r: [0.5, 0, 0], head: [0, 0.2, 0] });
  const leftToRight = copySide(start, "l");
  assert.deepEqual(leftToRight.joints.shoulder_r, [0, -0.4, 0.5]);
  assert.deepEqual(leftToRight.joints.finger1_r2, [0, 0, 1]);
  assert.equal(leftToRight.joints.elbow_r, undefined, "left elbow at rest: right elbow resets");
  assert.equal(leftToRight.joints.knee_r, undefined);
  assert.deepEqual(leftToRight.joints.shoulder_l, start.joints.shoulder_l, "source side unchanged");
  assert.deepEqual(leftToRight.joints.head, start.joints.head, "center unchanged");
  const rightToLeft = copySide(start, "r");
  assert.deepEqual(rightToLeft.joints.elbow_l, [0, -0.6, 0]);
  assert.deepEqual(rightToLeft.joints.knee_l, [0.5, 0, 0]);
  assert.equal(rightToLeft.joints.shoulder_l, undefined);
  // A symmetric pose copied either way is itself.
  const base = basePose();
  assert.deepEqual(norm(copySide(base, "l")), norm(base));
  assert.deepEqual(norm(copySide(base, "r")), norm(base));
});

test("reset goes back to the standing preset, not the T pose", () => {
  const base = basePose();
  assert.deepEqual(base, ultimatePoseForPreset(ULTIMATE_RIG_PRESETS.find((preset) => preset.id === "base")));
  assert.ok(base.joints.shoulder_l && base.joints.elbow_r, "arms down");
  const edited = pose({ shoulder_l: [0.2, 0.2, 0.2], elbow_l: [0, -1, 0], head: [0.1, 0, 0], knee_l: [1, 0, 0] });
  const arm = resetJoints(edited, ["shoulder_l", "elbow_l"]);
  assert.deepEqual(arm.joints.shoulder_l, base.joints.shoulder_l);
  assert.deepEqual(arm.joints.elbow_l, base.joints.elbow_l);
  assert.deepEqual(arm.joints.head, [0.1, 0, 0], "other joints stay");
  const leg = resetJoints(edited, groupJoints("왼다리"));
  assert.equal(leg.joints.knee_l, undefined, "a joint the standing pose leaves at rest is removed");
  assert.notEqual(arm.joints.shoulder_l, base.joints.shoulder_l, "a copy, not the preset's own array");
});

test("hand shapes set every knuckle of one hand on the curl axis", () => {
  const fist = HAND_SHAPES.find((shape) => shape.id === "fist").shape;
  const left = applyHandShape(createUltimateRigPose(), "l", fist);
  const right = applyHandShape(createUltimateRigPose(), "r", fist);
  assert.equal(Object.keys(left.joints).length, 15, "five digits, three knuckles, one hand");
  assert.ok(Object.keys(left.joints).every((id) => /_l\d$/.test(id)));
  assert.deepEqual(left.joints.finger2_l1.map(deg), [0, 0, -88]);
  assert.deepEqual(right.joints.finger2_r1.map(deg), [0, 0, 88]);
  // Ring and little fingers are set by the shape itself, not copied from the middle finger.
  assert.deepEqual(left.joints.finger4_l2.map(deg), [0, 0, -95]);
  const point = applyHandShape(createUltimateRigPose(), "r", HAND_SHAPES.find((shape) => shape.id === "point").shape);
  assert.deepEqual(point.joints.finger1_r1.map(deg), [0, 0, 0]);
  assert.deepEqual(point.joints.finger3_r1.map(deg), [0, 0, 90]);
  // Left and right shapes are mirror images.
  assert.deepEqual(norm(flipPose(left)), norm(right));
  // Limits apply when on: the thumbs-up thumb lifts only as far as the thumb allows.
  const up = HAND_SHAPES.find((shape) => shape.id === "thumbs_up").shape;
  assert.equal(deg(applyHandShape(createUltimateRigPose(), "l", up).joints.thumb_l1[2]), 15);
  assert.equal(deg(applyHandShape(createUltimateRigPose(), "l", up, false).joints.thumb_l1[2]), 30);
  // Every preset on either hand is a valid stored pose inside the limits.
  for (const { shape } of HAND_SHAPES) for (const side of ["l", "r"]) {
    const result = applyHandShape(createUltimateRigPose(), side, shape);
    assert.ok(ultimateRigPoseSchema.safeParse(result).success);
    for (const [id, rotation] of Object.entries(result.joints)) assert.ok(withinLimits(id, rotation), id);
  }
  // Other joints are untouched.
  assert.deepEqual(applyHandShape(pose({ head: [0.1, 0, 0] }), "l", fist).joints.head, [0.1, 0, 0]);
});

test("grip blends open to fist and reads back", () => {
  const open = HAND_SHAPES[0].shape;
  const fist = HAND_SHAPES[1].shape;
  assert.deepEqual(gripShape(0), open);
  assert.deepEqual(gripShape(1), fist);
  assert.deepEqual(gripShape(0.5).finger1, [44, 49, 36]);
  for (const amount of [0, 0.25, 0.6, 1]) for (const side of ["l", "r"]) {
    const gripped = applyHandShape(createUltimateRigPose(), side, gripShape(amount));
    assert.ok(Math.abs(handGrip(gripped, side) - amount) < 1e-9, `${side} ${amount}`);
  }
  assert.equal(handGrip(createUltimateRigPose(), "l"), 0, "a T-pose hand reads as open");
});

test("on the real GLB hierarchy a flipped pose is the mirror image of the original", () => {
  const THREE = require("three");
  const raw = fs.readFileSync("public/models/ultimate-bony.glb");
  const gltf = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)).toString());
  // Joint world positions for a pose, from the asset's own node hierarchy (no mesh data).
  function joints(value) {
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
    for (const id of ids) scene.getObjectByName(ULTIMATE_JOINTS[id].node).rotation.set(...(value.joints[id] ?? [0, 0, 0]), "XYZ");
    scene.updateMatrixWorld(true);
    return Object.fromEntries(ids.map((id) => [id, scene.getObjectByName(ULTIMATE_JOINTS[id].node).getWorldPosition(new THREE.Vector3())]));
  }
  const rest = joints(createUltimateRigPose());
  const size = rest.head.distanceTo(rest.ankle_l);
  for (const id of ["wave", "kick", "think", "contrapposto", "dodge"]) {
    const original = applyHandShape(ultimatePoseForPreset(ULTIMATE_RIG_PRESETS.find((preset) => preset.id === id)), "r", HAND_SHAPES.find((shape) => shape.id === "point").shape);
    const before = joints(original);
    const after = joints(flipPose(original));
    for (const joint of ids) {
      // Mirrored across the body's midline (the root's x).
      const expected = before[mirrorJointId(joint)].clone();
      expected.x = 2 * rest.root.x - expected.x;
      assert.ok(after[joint].distanceTo(expected) < size * 1e-3, `${id} ${joint}: ${after[joint].toArray()} vs ${expected.toArray()}`);
    }
  }
});
