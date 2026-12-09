/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript directly in node:test. */
// Analytic limb IK (lib/pose/ultimate-rig-limb-ik.ts) on the real GLB hierarchy: node --test scripts/test-ultimate-limb-ik.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
const THREE = require("three");
require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 } }).outputText, filename);
};
const { solveLimbIkAnalytic, limbChain, pickEuler, LIMB_CHAINS } = require("../lib/pose/ultimate-rig-limb-ik.ts");
const { ULTIMATE_JOINTS } = require("../lib/pose/ultimate-rig.ts");
const { ULTIMATE_JOINT_LIMITS } = require("../lib/pose/ultimate-rig-limits.ts");
const raw = fs.readFileSync("public/models/ultimate-bony.glb");
const gltf = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)).toString());

/** The asset's bone hierarchy, placed like a workroom figure (moved, turned, scaled). */
function makeRig() {
  const nodes = gltf.nodes.map((node) => {
    const object = new THREE.Object3D();
    object.name = node.name ?? "";
    if (node.translation) object.position.fromArray(node.translation);
    if (node.rotation) object.quaternion.fromArray(node.rotation);
    if (node.scale) object.scale.fromArray(node.scale);
    return object;
  });
  gltf.nodes.forEach((node, index) => (node.children ?? []).forEach((child) => nodes[index].add(nodes[child])));
  const figure = new THREE.Group();
  figure.position.set(0.4, 0.1, -0.3);
  figure.rotation.y = 0.6;
  figure.scale.setScalar(0.17);
  for (const index of gltf.scenes[gltf.scene ?? 0].nodes) figure.add(nodes[index]);
  figure.updateMatrixWorld(true);
  return figure;
}
const bone = (rig, id) => rig.getObjectByName(ULTIMATE_JOINTS[id].node);
const at = (rig, id) => bone(rig, id).getWorldPosition(new THREE.Vector3());
const inLimits = (id, r) => r.every((angle, axis) => {
  const [min, max] = ULTIMATE_JOINT_LIMITS[id][axis];
  return angle >= min * Math.PI / 180 - 1e-9 && angle <= max * Math.PI / 180 + 1e-9;
});
// Deterministic pseudo-random numbers.
let seed = 7;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const within = (id, axis, margin = 0.8) => {
  const [min, max] = ULTIMATE_JOINT_LIMITS[id][axis];
  return (min + (max - min) * (0.5 + (random() - 0.5) * margin)) * Math.PI / 180;
};

for (const effector of Object.keys(LIMB_CHAINS)) {
  test(`${effector}: targets made by forward kinematics are reached, inside the limits`, () => {
    const [upper, hinge] = limbChain(effector);
    for (let trial = 0; trial < 40; trial++) {
      const rig = makeRig();
      for (const id of [upper, hinge]) bone(rig, id).rotation.set(within(id, 0), within(id, 1), within(id, 2));
      rig.updateMatrixWorld(true);
      const target = at(rig, effector);
      // Start somewhere else: the rest pose.
      bone(rig, upper).rotation.set(0, 0, 0);
      bone(rig, hinge).rotation.set(0, 0, 0);
      const result = solveLimbIkAnalytic(rig, effector, target, { tolerance: 0.002, refine: true });
      assert.ok(result.reached, `trial ${trial}: residual ${result.distance}`);
      assert.ok(inLimits(upper, result.rotations[upper]) && inLimits(hinge, result.rotations[hinge]), `trial ${trial} stays in limits`);
      // The hinge moves only its bend channel; the knee's locked axes stay zero.
      if (hinge.startsWith("knee")) assert.deepEqual(result.rotations[hinge].slice(1), [0, 0]);
      else assert.equal(result.rotations[hinge][2], 0);
    }
  });
}

test("the elbow keeps its forearm twist and only bends", () => {
  const rig = makeRig();
  bone(rig, "elbow_l").rotation.set(0.4, -0.3, 0);
  rig.updateMatrixWorld(true);
  const target = at(rig, "wrist_l").add(new THREE.Vector3(0, -0.05, 0.03));
  const result = solveLimbIkAnalytic(rig, "wrist_l", target);
  assert.ok(Math.abs(result.rotations.elbow_l[0] - 0.4) < 1e-12, "twist (X) untouched");
  assert.ok(result.reached, `residual ${result.distance}`);
});

test("an unreachable target stretches the limb toward it and reports the miss", () => {
  const rig = makeRig();
  const shoulder = at(rig, "shoulder_r");
  const far = shoulder.clone().add(new THREE.Vector3(-1, 0.6, 0.8));
  const result = solveLimbIkAnalytic(rig, "wrist_r", far);
  assert.equal(result.reached, false);
  const wrist = at(rig, "wrist_r");
  const toTarget = far.clone().sub(shoulder).normalize();
  const toWrist = wrist.clone().sub(shoulder).normalize();
  assert.ok(toTarget.dot(toWrist) > 0.98, `limb points at the target (${toTarget.dot(toWrist)})`);
  assert.ok(Math.abs(result.distance - (far.distanceTo(shoulder) - wrist.distanceTo(shoulder))) < 1e-6, "the miss is what the straight limb leaves");
  assert.ok(inLimits("shoulder_r", result.rotations.shoulder_r) && inLimits("elbow_r", result.rotations.elbow_r));
});

test("a target behind the limits is a miss judged on the real pose, never past the limits", () => {
  const rig = makeRig();
  // The foot straight above the hip, a leg's length up: the hip bends forward 100° at most.
  const hip = at(rig, "hip_l");
  const behind = hip.clone().add(new THREE.Vector3(0, 0.6, 0));
  const result = solveLimbIkAnalytic(rig, "ankle_l", behind);
  assert.equal(result.reached, false);
  assert.ok(inLimits("hip_l", result.rotations.hip_l) && inLimits("knee_l", result.rotations.knee_l));
  const free = solveLimbIkAnalytic(makeRig(), "ankle_l", behind, { enforceLimits: false });
  assert.ok(free.distance < result.distance, "without limits it gets closer");
});

test("the knee bends forward and the elbow backward (pole vectors)", () => {
  const rig = makeRig();
  const forward = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.6);
  // Feet up toward the hips: the knee comes forward.
  const ankle = at(rig, "ankle_l");
  const hip = at(rig, "hip_l");
  solveLimbIkAnalytic(rig, "ankle_l", ankle.clone().lerp(hip, 0.4));
  const knee = at(rig, "knee_l");
  const mid = at(rig, "ankle_l").lerp(at(rig, "hip_l"), 0.5);
  assert.ok(knee.clone().sub(mid).dot(forward) > 0.01, "knee forward");
  // Hand toward the shoulder: the elbow goes back and down.
  const wrist = at(rig, "wrist_r");
  const shoulder = at(rig, "shoulder_r");
  solveLimbIkAnalytic(rig, "wrist_r", wrist.clone().lerp(shoulder, 0.5).add(forward.clone().multiplyScalar(0.05)));
  const elbow = at(rig, "elbow_r");
  const line = at(rig, "wrist_r").lerp(at(rig, "shoulder_r"), 0.5);
  assert.ok(elbow.clone().sub(line).dot(forward) < 0, "elbow behind the hand-shoulder line");
});

test("dragging in small steps changes the angles smoothly", () => {
  const rig = makeRig();
  bone(rig, "elbow_l").rotation.y = -0.7;
  rig.updateMatrixWorld(true);
  const start = at(rig, "wrist_l");
  let previous = null;
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const target = start.clone().add(new THREE.Vector3(-0.12 * t, -0.18 * Math.sin(t * Math.PI), 0.1 * t));
    const result = solveLimbIkAnalytic(rig, "wrist_l", target);
    const now = [...result.rotations.shoulder_l, ...result.rotations.elbow_l];
    if (previous) assert.ok(now.every((value, index) => Math.abs(value - previous[index]) < 0.2), `step ${i} jumps: ${now.map((v, k) => (v - previous[k]).toFixed(3))}`);
    previous = now;
  }
});

test("the hand keeps its world rotation while the arm moves", () => {
  const rig = makeRig();
  const wrist = bone(rig, "wrist_l");
  wrist.rotation.set(0.2, -0.1, 0.3);
  rig.updateMatrixWorld(true);
  const keep = wrist.getWorldQuaternion(new THREE.Quaternion());
  const target = at(rig, "wrist_l").add(new THREE.Vector3(-0.05, -0.1, 0.06));
  const result = solveLimbIkAnalytic(rig, "wrist_l", target, { endWorldQuaternion: keep });
  assert.ok(result.reached);
  assert.ok(result.rotations.wrist_l, "the wrist is part of the result");
  const now = wrist.getWorldQuaternion(new THREE.Quaternion());
  assert.ok(now.angleTo(keep) < 0.02, `hand turned ${now.angleTo(keep)} rad`);
  assert.ok(inLimits("wrist_l", result.rotations.wrist_l));
});

test("a shoulder turned past 90° picks the Euler form inside the limits", () => {
  // Y = 110° has a second XYZ form with Y = 70° and X, Z flipped by 180°, outside the X limit (±90°).
  const angles = [0.3, 110 * Math.PI / 180, -0.2];
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...angles, "XYZ"));
  const picked = pickEuler("shoulder_l", q, [0, 0, 0], true);
  picked.forEach((value, axis) => assert.ok(Math.abs(value - angles[axis]) < 1e-9, `axis ${axis}: ${value} vs ${angles[axis]}`));
});

test("another rig and bad input are left alone", () => {
  const rig = makeRig();
  const other = makeRig();
  const before = bone(other, "shoulder_l").rotation.toArray();
  solveLimbIkAnalytic(rig, "wrist_l", new THREE.Vector3(1, 1, 1));
  assert.deepEqual(bone(other, "shoulder_l").rotation.toArray(), before);
  assert.throws(() => solveLimbIkAnalytic(rig, "wrist_l", new THREE.Vector3(NaN, 0, 0)), RangeError);
  assert.throws(() => solveLimbIkAnalytic(rig, "elbow_l", new THREE.Vector3()), RangeError);
});
