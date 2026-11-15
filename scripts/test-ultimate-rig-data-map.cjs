/* eslint-disable @typescript-eslint/no-require-imports */
// Verifies the image-to-pose data map against the real GLB: node --test scripts/test-ultimate-rig-data-map.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
const THREE = require("three");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { ULTIMATE_JOINTS, createUltimateRigPose } = require("../lib/pose/ultimate-rig.ts");
const { ULTIMATE_JOINT_LIMITS } = require("../lib/pose/ultimate-rig-limits.ts");
const { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } = require("../lib/pose/ultimate-rig-presets.ts");
const map = require("../lib/pose/ultimate-rig-data-map.ts");
const { solveSemanticPose, describeUltimatePose } = require("../lib/pose/ultimate-rig-semantic-pose.ts");

const raw = fs.readFileSync("public/models/ultimate-bony.glb");
const gltf = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)).toString());
const ids = Object.keys(ULTIMATE_JOINTS);
const nodeToId = Object.fromEntries(ids.map((id) => [ULTIMATE_JOINTS[id].node, id]));
const parentIndex = {};
gltf.nodes.forEach((node, index) => (node.children ?? []).forEach((child) => { parentIndex[child] = index; }));

/** The real hierarchy with a pose applied exactly as the editor applies it. */
function rig(pose = createUltimateRigPose()) {
  const nodes = gltf.nodes.map((n) => {
    const o = new THREE.Object3D(); o.name = n.name ?? "";
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  gltf.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => nodes[i].add(nodes[c])));
  const scene = new THREE.Group();
  for (const i of gltf.scenes[gltf.scene ?? 0].nodes) scene.add(nodes[i]);
  for (const [id, rotation] of Object.entries(pose.joints)) scene.getObjectByName(ULTIMATE_JOINTS[id].node).rotation.set(...rotation, "XYZ");
  scene.updateWorldMatrix(true, true);
  return scene;
}
const position = (scene, name) => scene.getObjectByName(name).getWorldPosition(new THREE.Vector3());
const childNode = { shoulder: "LowerArm", elbow: "Hand", hip: "LowerLeg", knee: "Foot" };
const sideNode = (id) => (id.endsWith("_l") ? "Left" : "Right");
function limbDirection(scene, id) {
  const child = `${sideNode(id)}${childNode[id.split("_")[0]]}`;
  return position(scene, child).sub(position(scene, ULTIMATE_JOINTS[id].node)).normalize();
}
const degrees = (radians) => radians * 180 / Math.PI;

test("each of the 54 joints is driven by exactly one control, with GLB-consistent parents", () => {
  const driven = [...map.LIMB_IDS, ...Object.values(map.ANGLE_CONTROLS).flatMap((control) => control.members.map((member) => member.joint))];
  assert.equal(driven.length, 54);
  assert.deepEqual([...driven].sort(), [...ids].sort());
  for (const id of ids) {
    assert.ok(["limb", "angles"].includes(map.jointControl(id).kind));
    let index = parentIndex[gltf.nodes.findIndex((node) => node.name === ULTIMATE_JOINTS[id].node)];
    while (index !== undefined && !nodeToId[gltf.nodes[index].name]) {
      assert.equal(gltf.nodes[index].rotation, undefined, `${gltf.nodes[index].name} must keep an identity rest rotation`);
      index = parentIndex[index];
    }
    assert.equal(map.parentJoint(id), index === undefined ? null : nodeToId[gltf.nodes[index].name], id);
  }
});

test("limb rest directions equal the GLB bone directions", () => {
  const scene = rig();
  for (const id of map.LIMB_IDS) {
    const error = degrees(limbDirection(scene, id).angleTo(new THREE.Vector3(...map.LIMB_CONTROLS[id].rest)));
    assert.ok(error < 0.1, `${id}: ${error}`);
  }
});

// [probe node, expected world displacement] for +20 semantic degrees on one channel.
// The expectation is identical on both sides unless it names `out` (away from the midline).
function probes(control) {
  const side = control.endsWith("_l") ? "Left" : control.endsWith("_r") ? "Right" : null;
  const out = side === "Right" ? -1 : 1;
  const base = control.replace(/_[lr]$/, "");
  if (["root", "torso"].includes(base)) return [["Head", [0, 0, 1]], ["LeftUpperArm", [0, 0, -1]], ["Head", [1, 0, 0]]];
  if (base === "head") return [["Head_End", [0, 0, 1]], null, ["Head_End", [1, 0, 0]]];
  if (base === "clavicle") return [null, [`${side}LowerArm`, [0, 0, 1]], [`${side}LowerArm`, [0, 1, 0]]];
  if (base === "wrist") return [[`${side}Thumb1`, [0, -1, 0]], [`${side}Middle1`, [0, 0, 1]], [`${side}Middle1`, [0, 1, 0]]];
  if (base === "ankle") return [[`${side}Toes`, [0, -1, 0]], [`${side}Toes`, [out, 0, 0]], [`${side}Toes`, [out, 0, 0]]];
  if (base === "toes") return [[`${side}Toes_End`, [0, -1, 0]], null, null];
  if (base === "thumb") return [[`${side}Thumb_End`, [0, -1, -0.7]], [`${side}Thumb_End`, [-out, 0, 0]], [`${side}Thumb_End`, [-out, -0.5, 0]]];
  const finger = ["Index", "Middle", "Ring", "Pinky"][Number(base.at(-1)) - 1];
  return [null, [`${side}${finger}_End`, [0, 0, 1]], [`${side}${finger}_End`, [0, -1, 0]]];
}

test("a positive semantic value moves the real rig the way its channel says", () => {
  const rest = rig();
  for (const [id, control] of Object.entries(map.ANGLE_CONTROLS)) {
    const expected = probes(id);
    control.channels.forEach((channel, axis) => {
      assert.equal(channel === null, expected[axis] === null && !control.members.some((m) => m.share[axis]), `${id} axis ${axis}`);
      const range = map.channelRange(control, axis);
      if (!channel) return assert.equal(range, null);
      assert.ok(range[0] <= 0 && range[1] > 0 && range.every(Number.isFinite), `${id}.${channel.name} range ${range}`);
      if (!expected[axis]) return;
      const value = [0, 0, 0];
      value[axis] = Math.min(20, range[1]);
      const solved = solveSemanticPose({ angles: { [id]: value } }, createUltimateRigPose());
      assert.deepEqual(solved.rejected, []);
      const [node, direction] = expected[axis];
      const moved = position(rig(solved.pose), node).sub(position(rest, node));
      const cosine = moved.clone().normalize().dot(new THREE.Vector3(...direction).normalize());
      assert.ok(moved.length() > 1e-3 && cosine > 0.5, `${id}.${channel.name} moved ${node} by ${moved.toArray().map((v) => v.toFixed(3))}`);
    });
  }
  // Turning the head left swings the face (local +Z) toward the subject's left.
  const turned = solveSemanticPose({ angles: { head: [0, 30, 0] } }, createUltimateRigPose()).pose;
  const face = new THREE.Vector3(0, 0, 1).applyQuaternion(rig(turned).getObjectByName("Head").getWorldQuaternion(new THREE.Quaternion()));
  assert.ok(face.x > 0.4);
});

test("group controls spread evenly and stay inside the editor limits", () => {
  const { pose, applied } = solveSemanticPose({ angles: { torso: [40, -20, 12], finger1_r: [0, 5, 90], head: [999, 0, 0] } }, createUltimateRigPose());
  for (const joint of ["spine", "spine1", "spine2", "chest"]) {
    assert.deepEqual(pose.joints[joint].map((v) => Math.round(degrees(v))), [10, -5, -3]);
  }
  assert.deepEqual(pose.joints.finger1_r1.map((v) => Math.round(degrees(v))), [0, 5, 90]);
  assert.deepEqual(pose.joints.finger1_r3.map((v) => Math.round(degrees(v))), [0, 0, 90]);
  assert.equal(Math.round(degrees(pose.joints.head[0])), ULTIMATE_JOINT_LIMITS.head[0][1]);
  assert.equal(new Set(applied).size, applied.length);
});

test("every built-in preset survives describe -> solve with the same limb directions", () => {
  let worst = 0;
  for (const preset of ULTIMATE_RIG_PRESETS) {
    const original = ultimatePoseForPreset(preset);
    const semantic = describeUltimatePose(original);
    const solved = solveSemanticPose(semantic, createUltimateRigPose());
    assert.deepEqual(solved.rejected, [], preset.id);
    const [a, b] = [rig(original), rig(solved.pose)];
    for (const id of map.LIMB_IDS) {
      const error = degrees(limbDirection(a, id).angleTo(limbDirection(b, id)));
      worst = Math.max(worst, error);
      assert.ok(error < 3, `${preset.id} ${id}: ${error.toFixed(2)} degrees`);
    }
    for (const [id, rotation] of Object.entries(solved.pose.joints)) {
      rotation.forEach((value, axis) => {
        const [min, max] = ULTIMATE_JOINT_LIMITS[id][axis];
        assert.ok(degrees(value) >= min - 1e-6 && degrees(value) <= max + 1e-6, `${preset.id} ${id}`);
      });
    }
  }
  console.log(`worst preset limb direction error: ${worst.toFixed(2)} degrees`);
});

test("natural defaults: a hanging straight arm has no elbow bend or twist, a missing part is untouched", () => {
  const base = createUltimateRigPose();
  base.joints.knee_r = [0.5, 0, 0];
  const down = [0.2, -0.98, 0];
  const { pose, applied, rejected } = solveSemanticPose({ limbs: { shoulder_l: down, elbow_l: down, knee_l: [0, -1, 0] } }, base);
  assert.ok(Math.abs(degrees(pose.joints.shoulder_l[2]) + 78.5) < 1 && Math.abs(pose.joints.shoulder_l[0]) < 1e-6);
  assert.ok(pose.joints.elbow_l.every((value) => Math.abs(value) < 1e-6));
  assert.deepEqual(pose.joints.knee_r, [0.5, 0, 0]);
  assert.deepEqual(applied.sort(), ["elbow_l", "shoulder_l"]);
  assert.deepEqual(rejected, [{ id: "knee_l", reason: "parent-missing" }]);
  assert.deepEqual(base.joints, { knee_r: [0.5, 0, 0] });
});

test("impossible or malformed input is rejected instead of approximated", () => {
  const result = solveSemanticPose({
    // A shin pointing forward of a straight-down thigh would need the knee to bend the wrong way.
    limbs: { hip_l: [0, -1, 0], knee_l: [0, -0.3, 1], shoulder_r: [0, 0, 0] },
    angles: { nope: [0, 0, 0], torso: [1, 2, Number.NaN] },
  }, createUltimateRigPose());
  assert.deepEqual(result.applied, ["hip_l"]);
  const reasons = Object.fromEntries(result.rejected.map((entry) => [entry.id, entry.reason]));
  assert.deepEqual(reasons, { nope: "unknown-control", torso: "invalid-value", shoulder_r: "invalid-value", knee_l: "unreachable" });
});

test("the prompt names every control and stays compact", () => {
  const prompt = map.rigDataMapPrompt();
  for (const id of map.POSE_PART_IDS) assert.ok(prompt.includes(`- ${id}:`), id);
  assert.equal(map.POSE_PART_IDS.length, 8 + 21);
  assert.ok(prompt.length < 12000, `prompt is ${prompt.length} characters`);
});

test("every reference example sent to the model solves on the rig without a rejected part", () => {
  const { REFERENCE_POSE_EXAMPLES, referencePoseExamplesText } = require("../lib/pose/reference-pose-examples.ts");
  assert.deepEqual(REFERENCE_POSE_EXAMPLES.map((example) => example.id), ["base", "cheer", "sit", "squat", "run", "think", "punch", "kneel_one"]);
  for (const example of REFERENCE_POSE_EXAMPLES) {
    const solved = solveSemanticPose(example.pose, createUltimateRigPose());
    assert.deepEqual(solved.rejected, [], example.id);
    const scene = rig(solved.pose);
    for (const id of map.LIMB_IDS) {
      const error = degrees(limbDirection(scene, id).angleTo(new THREE.Vector3(...example.pose.limbs[id]).normalize()));
      assert.ok(error < 5, `${example.id} ${id}: ${error.toFixed(1)} degrees`);
    }
  }
  assert.match(referencePoseExamplesText(), /- squat \(crouching low with both feet flat on the ground\): /);
});
