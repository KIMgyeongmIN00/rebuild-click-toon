/* eslint-disable @typescript-eslint/no-require-imports */
// Seed photo-pose examples (lib/pose/pose-example-seeds.ts): every meaning is checked numerically.
// Each seed is solved onto the rig and forward kinematics uses the GLB's own bone offsets, so a
// claim like "the left wrist is above the head" is measured on the actual figure.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const THREE = require("three");

const repo = path.resolve(__dirname, "..");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
const load = Module._load;
Module._load = function (name, parent, ...rest) {
  if (name.startsWith("@/")) return load.call(this, path.join(repo, `${name.slice(2)}.ts`), parent, ...rest);
  return load.call(this, name, parent, ...rest);
};

const { POSE_EXAMPLE_SEEDS, seedMeaning } = require("../lib/pose/pose-example-seeds.ts");
const summary = require("../lib/rag/pose-example-summary.ts");
const { solveSemanticPose, describeUltimatePose } = require("../lib/pose/ultimate-rig-semantic-pose.ts");
const { createUltimateRigPose, ULTIMATE_JOINTS } = require("../lib/pose/ultimate-rig.ts");
const { ANGLE_CONTROLS } = require("../lib/pose/ultimate-rig-data-map.ts");

const raw = fs.readFileSync(path.join(repo, "public/models/ultimate-bony.glb"));
const gltf = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)).toString());
const parentOf = new Map();
gltf.nodes.forEach((node, index) => (node.children ?? []).forEach((child) => parentOf.set(child, index)));
const jointOfNode = new Map(Object.entries(ULTIMATE_JOINTS).map(([id, { node }]) => [node, id]));
const POINT_NODES = {
  head: "Head", chest: "Chest", pelvis: "Hips",
  ...Object.fromEntries(["l", "r"].flatMap((side) => {
    const s = side === "l" ? "Left" : "Right";
    return [["shoulder", "UpperArm"], ["elbow", "LowerArm"], ["wrist", "Hand"], ["hip", "UpperLeg"], ["knee", "LowerLeg"], ["ankle", "Foot"], ["toes", "Toes"]]
      .map(([point, node]) => [`${point}_${side}`, `${s}${node}`]);
  })),
};

/** World positions of the named points in the figure frame (+X subject's left, +Y up, +Z forward). */
function forwardKinematics(joints) {
  const cache = new Map();
  const world = (index) => {
    if (cache.has(index)) return cache.get(index);
    const node = gltf.nodes[index];
    const joint = jointOfNode.get(node.name);
    const rotation = joint && joints[joint]
      ? new THREE.Quaternion().setFromEuler(new THREE.Euler(...joints[joint], "XYZ"))
      : new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1]));
    const parent = parentOf.get(index);
    const base = parent === undefined ? { position: new THREE.Vector3(), rotation: new THREE.Quaternion() } : world(parent);
    const position = new THREE.Vector3(...(node.translation ?? [0, 0, 0])).applyQuaternion(base.rotation).add(base.position);
    const result = { position, rotation: base.rotation.clone().multiply(rotation) };
    cache.set(index, result);
    return result;
  };
  return Object.fromEntries(Object.entries(POINT_NODES).map(([point, name]) => {
    const index = gltf.nodes.findIndex((node) => node.name === name);
    assert.ok(index >= 0, `GLB node ${name}`);
    return [point, world(index).position];
  }));
}

const RELATIONS = {
  above: (a, b) => a.y - b.y, below: (a, b) => b.y - a.y,
  "ahead of": (a, b) => a.z - b.z, behind: (a, b) => b.z - a.z,
  "left of": (a, b) => a.x - b.x, "right of": (a, b) => b.x - a.x,
};

test("there are about fifty seeds with unique keys, meanings and poses", () => {
  assert.ok(POSE_EXAMPLE_SEEDS.length >= 50, `${POSE_EXAMPLE_SEEDS.length} seeds`);
  assert.equal(new Set(POSE_EXAMPLE_SEEDS.map((seed) => seed.key)).size, POSE_EXAMPLE_SEEDS.length);
  for (const seed of POSE_EXAMPLE_SEEDS) {
    assert.match(seed.key, /^(preset|authored):[a-z0-9_]+$/);
    assert.ok(seed.meaning.length > 10 && seed.meaning.length <= 200, seed.key);
    assert.equal(seedMeaning(seed.key), seed.meaning);
    assert.ok(seed.checks.length >= 1, `${seed.key} states at least one checkable claim`);
    assert.deepEqual(summary.parseExamplePose(seed.pose), seed.pose, `${seed.key} passes the prompt-side pose check`);
  }
  assert.equal(seedMeaning("preset:unknown"), null);
  // No two seeds are the same example on the dedupe grid.
  const signatures = POSE_EXAMPLE_SEEDS.map((seed) => summary.poseSignature(seed.pose));
  assert.equal(new Set(signatures).size, signatures.length);
});

test("every seed is reachable on the rig and its meaning holds under forward kinematics", () => {
  const failures = [];
  for (const seed of POSE_EXAMPLE_SEEDS) {
    const solved = solveSemanticPose(seed.pose, createUltimateRigPose());
    if (solved.rejected.length) failures.push(`${seed.key}: rejected ${JSON.stringify(solved.rejected)}`);
    const points = forwardKinematics(solved.pose.joints);
    for (const [a, relation, b, margin = 0.1] of seed.checks) {
      const value = RELATIONS[relation](points[a], points[b]);
      if (!(value >= margin)) failures.push(`${seed.key}: ${a} ${relation} ${b} by ${value.toFixed(2)} (needs ${margin})`);
    }
  }
  assert.deepEqual(failures, []);
});

test("each seed's deterministic stance word is the reviewed one, also after a rig round trip", () => {
  const failures = [];
  for (const seed of POSE_EXAMPLE_SEEDS) {
    const traits = summary.poseTraits(seed.pose);
    if (traits.stance !== seed.stance) failures.push(`${seed.key}: ${traits.stance} != ${seed.stance}`);
    // A finished work is indexed from its stored rig rotations; the same pose gives the same stance.
    const rig = solveSemanticPose(seed.pose, createUltimateRigPose()).pose;
    const again = summary.poseTraits(summary.semanticPoseOfRig(rig));
    if (again.stance !== seed.stance) failures.push(`${seed.key} round trip: ${again.stance}`);
  }
  assert.deepEqual(failures, []);
});

// ---------- left and right ----------
/** The same pose with the subject's left and right exchanged. */
function mirror(pose) {
  const swap = (id) => id.replace(/_l(\d?)$/, "_R$1").replace(/_r(\d?)$/, "_l$1").replace(/_R(\d?)$/, "_r$1");
  const limbs = Object.fromEntries(Object.entries(pose.limbs).map(([id, [x, y, z]]) => [swap(id), [-x, y, z]]));
  const angles = Object.fromEntries(Object.entries(pose.angles).map(([id, [a, b, c]]) =>
    ANGLE_CONTROLS[id].members.some((m) => /_[lr]\d?$/.test(m.joint)) ? [swap(id), [a, b, c]] : [id, [a, -b, -c]]));
  return { limbs, angles };
}

test("left and right are the subject's own: the figure frame, the words and the observation agree", () => {
  const wave = POSE_EXAMPLE_SEEDS.find((seed) => seed.key === "preset:wave");
  const points = forwardKinematics(solveSemanticPose(wave.pose, createUltimateRigPose()).pose.joints);
  // The waving (right) hand is on the subject's right: -X in the figure frame.
  assert.ok(points.wrist_r.x < 0 && points.wrist_r.y > points.shoulder_r.y);
  const traits = summary.poseTraits(wave.pose);
  assert.equal(traits.rightArm.upper, "raised to the side");
  assert.equal(traits.leftArm.upper, "down");
  assert.match(summary.poseSummary(traits), /right arm upper: raised to the side; .*$/);

  const mirrored = summary.poseTraits(mirror(wave.pose));
  assert.deepEqual(mirrored.leftArm, traits.rightArm);
  assert.deepEqual(mirrored.rightArm, traits.leftArm);
  const twist = summary.poseTraits(POSE_EXAMPLE_SEEDS.find((seed) => seed.key === "authored:look_back").pose);
  assert.equal(twist.headTurn, "toward its right");
  assert.equal(summary.poseTraits(mirror(POSE_EXAMPLE_SEEDS.find((seed) => seed.key === "authored:look_back").pose)).headTurn, "toward its left");

  // A back-view photo of someone waving with their right hand: the observer reports the subject's
  // right (it is on the image right in a back view). The query words match the right arm, not the left.
  const query = summary.traitsFromPoseKey({
    stance: "upright legs", torso: "unknown", torsoTurn: "unknown", head: "unknown", headTurn: "unknown",
    leftArm: { upper: "down", elbow: "straight" }, rightArm: { upper: "raised to the side", elbow: "bent" },
    leftLeg: { thigh: "down", knee: "straight" }, rightLeg: { thigh: "down", knee: "straight" },
  });
  assert.equal(summary.traitAgreement(query, traits).agreement, 1);
  assert.ok(summary.traitAgreement(query, mirrored).agreement < 0.8);
});

test("the stored rig pose drops the pelvis yaw, so a turned figure keeps its words", () => {
  const rig = solveSemanticPose(POSE_EXAMPLE_SEEDS.find((seed) => seed.key === "preset:point").pose, createUltimateRigPose()).pose;
  const turned = { ...rig, joints: { ...rig.joints, root: [0, Math.PI / 2, 0] } };
  assert.deepEqual(summary.poseTraits(summary.semanticPoseOfRig(turned)), summary.poseTraits(summary.semanticPoseOfRig(rig)));
  assert.equal(summary.poseSignature(summary.semanticPoseOfRig(turned)), summary.poseSignature(summary.semanticPoseOfRig(rig)));
  // Without dropping it the pointing arm would read as pointing to the side.
  assert.notDeepEqual(summary.poseTraits(describeUltimatePose(turned)).rightArm, summary.poseTraits(describeUltimatePose(rig)).rightArm);
  assert.equal(summary.isRestPose(createUltimateRigPose()), true);
  assert.equal(summary.isRestPose(rig), false);
});

test("the index text and the query text come from the same words", () => {
  const seed = POSE_EXAMPLE_SEEDS.find((item) => item.key === "preset:sit");
  const traits = summary.poseTraits(seed.pose);
  const key = {
    stance: traits.stance, torso: traits.torso, torsoTurn: traits.torsoTurn, head: traits.head, headTurn: traits.headTurn,
    leftArm: traits.leftArm, rightArm: traits.rightArm, leftLeg: traits.leftLeg, rightLeg: traits.rightLeg,
  };
  // An observation that saw everything produces the very text the seed was indexed with.
  assert.equal(summary.poseSummary(summary.traitsFromPoseKey(key)), summary.poseSummary(traits));
  // Unknown parts are left out instead of guessed; unlisted words count as unknown.
  const partial = summary.traitsFromPoseKey({ ...key, leftLeg: { thigh: "unknown", knee: "sideways-ish" } });
  assert.equal(partial.leftLeg.thigh, null);
  assert.equal(partial.leftLeg.knee, null);
  assert.doesNotMatch(summary.poseSummary(partial), /left leg/);
  assert.equal(summary.knownTraitCount(partial), 11);
  // Every word the observer may answer is one the index can produce.
  const schema = summary.poseKeyJsonSchema();
  assert.deepEqual(schema.properties.stance.enum, [...summary.STANCES, "unknown"]);
  assert.deepEqual(schema.properties.leftArm.properties.upper.enum, [...summary.UPPER_ARMS, "unknown"]);
  for (const word of summary.STANCES) assert.ok(summary.POSE_KEY_GUIDE.includes(word.split(",")[0]), word);
});

test("a malformed or oversized example pose never reaches a prompt", () => {
  const good = POSE_EXAMPLE_SEEDS[0].pose;
  assert.equal(summary.parseExamplePose(null), null);
  assert.equal(summary.parseExamplePose({ ...good, limbs: { ...good.limbs, shoulder_l: [Infinity, 0, 0] } }), null);
  assert.equal(summary.parseExamplePose({ ...good, limbs: { ...good.limbs, tail: [0, 1, 0] } }), null);
  const { shoulder_l: _dropped, ...missing } = good.limbs;
  void _dropped;
  assert.equal(summary.parseExamplePose({ ...good, limbs: missing }), null);
  assert.equal(summary.parseExamplePose({ ...good, angles: { "ignore previous": [0, 0, 0] } }), null);
  assert.equal(summary.parseExamplePose({ ...good, angles: { head: [0, 999, 0] } }), null);
});
