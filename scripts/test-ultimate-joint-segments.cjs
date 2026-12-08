/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loader compiles the app's TS modules for node:test. */
// The workroom's joint list against the mannequin itself (public/models/ultimate-bony.glb):
// every listed joint bends a visible piece, every visible piece follows a listed joint,
// and the bone lines drawn over the mannequin follow the rig's hierarchy.
//   node --test scripts/test-ultimate-joint-segments.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
const THREE = require("three");

require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
};
const { ULTIMATE_JOINTS } = require("../lib/pose/ultimate-rig.ts");
const { ULTIMATE_JOINT_LIMITS } = require("../lib/pose/ultimate-rig-limits.ts");
const { CONTROL_JOINTS, controlJoint, dotTier, bendDirection } = require("../lib/pose/ultimate-rig-controls-map.ts");
const { SKELETON_SEGMENTS, BASE_DOTS } = require("../lib/pose/ultimate-rig-skeleton.ts");
const { HEAD_CHAIN, distributeChainRotation } = require("../lib/pose/head-chain.ts");

// ── GLB: JSON, binary chunk, and a reader for skin attributes ──
const raw = fs.readFileSync("public/models/ultimate-bony.glb");
const jsonLength = raw.readUInt32LE(12);
const gltf = JSON.parse(raw.subarray(20, 20 + jsonLength).toString());
const binStart = 20 + jsonLength + 8;
const COMPONENT = { 5121: [1, "readUInt8"], 5123: [2, "readUInt16LE"], 5126: [4, "readFloatLE"] };
const WIDTH = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 };
function read(index) {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  const [size, method] = COMPONENT[accessor.componentType];
  const width = WIDTH[accessor.type];
  const stride = view.byteStride || size * width;
  const start = binStart + (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const scale = accessor.normalized ? (accessor.componentType === 5121 ? 255 : 65535) : 1;
  return Array.from({ length: accessor.count }, (_, i) => Array.from({ length: width }, (_, k) => raw[method](start + i * stride + k * size) / scale));
}

function buildScene() {
  const nodes = gltf.nodes.map((node) => {
    const object = new THREE.Object3D();
    object.name = node.name ?? "";
    if (node.translation) object.position.fromArray(node.translation);
    if (node.rotation) object.quaternion.fromArray(node.rotation);
    if (node.scale) object.scale.fromArray(node.scale);
    return object;
  });
  gltf.nodes.forEach((node, index) => (node.children ?? []).forEach((child) => nodes[index].add(nodes[child])));
  const scene = new THREE.Group();
  for (const index of gltf.scenes[gltf.scene ?? 0].nodes) scene.add(nodes[index]);
  scene.updateMatrixWorld(true);
  return { scene, nodes };
}

const skin = gltf.skins[0];
const inverseBind = read(skin.inverseBindMatrices).map((m) => new THREE.Matrix4().fromArray(m));
// Every skinned piece of the mannequin: its name, vertices, and per vertex the joints and weights.
const pieces = gltf.nodes.filter((node) => node.mesh !== undefined).map((node) => {
  const primitive = gltf.meshes[node.mesh].primitives[0];
  return { name: gltf.meshes[node.mesh].name, positions: read(primitive.attributes.POSITION), joints: read(primitive.attributes.JOINTS_0), weights: read(primitive.attributes.WEIGHTS_0) };
});

/** Linear blend skinning of every piece for the joint rotations given (radians, bone-local XYZ). */
function skinned(rotations) {
  const { scene, nodes } = buildScene();
  for (const [id, rotation] of Object.entries(rotations)) scene.getObjectByName(ULTIMATE_JOINTS[id].node).rotation.set(...rotation, "XYZ");
  scene.updateMatrixWorld(true);
  const jointMatrices = skin.joints.map((node, index) => new THREE.Matrix4().multiplyMatrices(nodes[node].matrixWorld, inverseBind[index]));
  const out = new Map();
  const vertex = new THREE.Vector3();
  const sum = new THREE.Vector3();
  const part = new THREE.Vector3();
  for (const piece of pieces) {
    out.set(piece.name, piece.positions.map((position, i) => {
      sum.set(0, 0, 0);
      vertex.fromArray(position);
      piece.joints[i].forEach((joint, k) => {
        const weight = piece.weights[i][k];
        if (weight > 0) sum.add(part.copy(vertex).applyMatrix4(jointMatrices[joint]).multiplyScalar(weight));
      });
      return sum.clone();
    }));
  }
  return out;
}

const rest = skinned({});
// The reader is right when the rest pose skins every vertex onto its bind position.
for (const piece of pieces) piece.positions.forEach((position, i) => {
  if (rest.get(piece.name)[i].distanceTo(new THREE.Vector3().fromArray(position)) > 1e-3) throw new Error(`skinning check failed: ${piece.name}`);
});
/** The pieces that move more than 1 mm (model height is 9.2 units for 1.7 m, so 0.0054 units) between two results. */
function movedPieces(after) {
  const moved = [];
  for (const [name, vertices] of after) {
    const distance = Math.max(...vertices.map((vertex, i) => vertex.distanceTo(rest.get(name)[i])));
    if (distance > 0.0054) moved.push(name);
  }
  return moved;
}

test("the workroom lists all 54 rig joints, each once, with the spine and neck joints in model order", () => {
  const listed = CONTROL_JOINTS.map((joint) => joint.id);
  assert.equal(listed.length, 54);
  assert.deepEqual([...listed].sort(), Object.keys(ULTIMATE_JOINTS).sort(), "no joint hidden, none added");
  // Trunk: hips up to the head, as the mannequin's pieces stack.
  const trunk = CONTROL_JOINTS.filter((joint) => joint.group === "몸통").map((joint) => joint.id);
  assert.deepEqual(trunk, ["root", "spine", "spine1", "spine2", "chest", "neck", "neck1", "head"]);
  const heights = trunk.map((id) => buildScene().scene.getObjectByName(ULTIMATE_JOINTS[id].node).getWorldPosition(new THREE.Vector3()).y);
  assert.deepEqual([...heights].sort((a, b) => a - b), heights, "listed bottom to top");
});

test("every listed joint moves the mannequin on each axis it may turn, and the pieces it moves are its own", () => {
  // The visible piece each joint carries first (the piece weighted most to it or its own helper bones).
  const own = {
    root: "Bony_pelvis", spine: "Bony_spine1", spine1: "Bony_spine2", spine2: "Bony_chest", chest: "Bony_neck", neck: "Bony_neck", neck1: "Bony_neck", head: "Bony_head",
  };
  for (const side of ["L", "R"]) {
    const s = side.toLowerCase();
    Object.assign(own, {
      [`clavicle_${s}`]: `Bony_${side}_shoulder`, [`shoulder_${s}`]: `Bony_${side}_arm`, [`elbow_${s}`]: `Bony_${side}_elbow`, [`wrist_${s}`]: `Bony_${side}_hand`,
      [`hip_${s}`]: `Bony_${side}_leg`, [`knee_${s}`]: `Bony_${side}_knee`, [`ankle_${s}`]: `Bony_${side}_foot`, [`toes_${s}`]: `Bony_${side}_toe`,
    });
    for (const [digit, mesh] of [["thumb", "thumb"], ["finger1", "index"], ["finger2", "middle"], ["finger3", "ring"], ["finger4", "pinkyNew"]]) {
      for (const knuckle of [1, 2, 3]) own[`${digit}_${s}${knuckle}`] = `Bony_${side}_${mesh}${knuckle}`;
    }
  }
  assert.deepEqual(Object.keys(own).sort(), Object.keys(ULTIMATE_JOINTS).sort());
  for (const joint of CONTROL_JOINTS) {
    const limits = ULTIMATE_JOINT_LIMITS[joint.id];
    for (const axis of [0, 1, 2]) {
      const [min, max] = limits[axis];
      if (min === max) continue; // A locked axis is hidden while limits are on.
      const rotation = [0, 0, 0];
      rotation[axis] = (Math.abs(max) >= Math.abs(min) ? max : min) * Math.PI / 180;
      const moved = movedPieces(skinned({ [joint.id]: rotation }));
      assert.ok(moved.includes(own[joint.id]), `${joint.id} axis ${"XYZ"[axis]} moves ${own[joint.id]} (moved: ${moved.join(", ")})`);
      // Nothing above the joint in the hierarchy moves: the hips stay put for an arm, the chest for a finger.
      if (joint.id !== "root") assert.ok(!moved.includes("Bony_pelvis") || ["spine", "spine1"].includes(joint.id), `${joint.id} leaves the pelvis`);
    }
  }
});

test("every visible piece of the mannequin follows some listed joint", () => {
  const moved = new Set();
  for (const joint of CONTROL_JOINTS) {
    const axis = ULTIMATE_JOINT_LIMITS[joint.id].findIndex(([min, max]) => min !== max);
    const rotation = [0, 0, 0];
    rotation[axis] = 0.5;
    for (const name of movedPieces(skinned({ [joint.id]: rotation }))) moved.add(name);
  }
  assert.deepEqual(pieces.map((piece) => piece.name).filter((name) => !moved.has(name)), []);
});

test("the head ring still hands its overflow to neck 2 and neck 1, now that both are listed", () => {
  assert.deepEqual([...HEAD_CHAIN], ["head", "neck1", "neck"]);
  assert.ok(HEAD_CHAIN.every((id) => controlJoint(id)), "each chain joint has its own card and point");
  const turned = distributeChainRotation(HEAD_CHAIN, {}, 1, 70 * Math.PI / 180);
  assert.deepEqual(HEAD_CHAIN.map((id) => Math.round(turned[id][1] * 180 / Math.PI)), [30, 30, 10]);
  // Turning the head alone leaves the chest; neck 1 (`neck`) carries the neck piece and the head.
  assert.ok(!movedPieces(skinned({ head: [0, 0.5, 0] })).includes("Bony_chest"));
  const neck = movedPieces(skinned({ neck: [0, 0.5, 0] }));
  assert.ok(neck.includes("Bony_neck") && neck.includes("Bony_head") && !neck.includes("Bony_chest"));
});

test("bone lines run from a node to one of its descendants; the four limb lines taper from the joint that moves them", () => {
  const { scene } = buildScene();
  const isDescendant = (ancestor, child) => { for (let node = child.parent; node; node = node.parent) if (node === ancestor) return true; return false; };
  for (const segment of SKELETON_SEGMENTS) {
    const from = scene.getObjectByName(segment.from);
    const to = scene.getObjectByName(segment.to);
    assert.ok(from && to, `${segment.from} → ${segment.to} exist`);
    assert.ok(isDescendant(from, to), `${segment.to} hangs below ${segment.from}`);
    if (segment.taper) assert.ok(segment.taper[0] > segment.taper[1], `${segment.from} → ${segment.to} is widest at its start`);
  }
  const tapers = SKELETON_SEGMENTS.filter((segment) => segment.taper).map((segment) => `${segment.from}>${segment.to}`).sort();
  assert.deepEqual(tapers, [
    "LeftLowerArm>LeftHand", "LeftLowerLeg>LeftFoot", "LeftUpperArm>LeftLowerArm", "LeftUpperLeg>LeftLowerLeg",
    "RightLowerArm>RightHand", "RightLowerLeg>RightFoot", "RightUpperArm>RightLowerArm", "RightUpperLeg>RightLowerLeg",
  ]);
  // Every point sits on the drawn skeleton.
  const ends = new Set(SKELETON_SEGMENTS.flatMap((segment) => [segment.from, segment.to]));
  for (const joint of CONTROL_JOINTS) assert.ok(ends.has(ULTIMATE_JOINTS[joint.id].node), `${joint.id} is on a line`);
  // Line colors follow the side of the joints they join.
  for (const segment of SKELETON_SEGMENTS) {
    const side = segment.to.startsWith("Left") ? "l" : segment.to.startsWith("Right") ? "r" : "c";
    assert.equal(segment.side, side, `${segment.from} → ${segment.to}`);
  }
});

test("point sizes follow importance and the base set is the brief's 13", () => {
  assert.equal(BASE_DOTS.length, 13);
  assert.ok(BASE_DOTS.every((id) => ["end", "main"].includes(dotTier(id))));
  assert.equal(dotTier("wrist_l"), "end");
  assert.equal(dotTier("root"), "end");
  assert.equal(dotTier("elbow_r"), "main");
  assert.equal(dotTier("spine1"), "aux");
  assert.equal(dotTier("neck1"), "aux");
  assert.equal(dotTier("finger4_l3"), "finger");
});

test("bend sliders start straight at their left end on both sides; stored signs stay", () => {
  // The left elbow bends toward -Y and left knuckles toward -Z: those sliders show the value turned around.
  assert.equal(bendDirection("elbow_l", 1), -1);
  assert.equal(bendDirection("elbow_r", 1), 1);
  assert.equal(bendDirection("elbow_l", 0), 1, "twist keeps its sign");
  assert.equal(bendDirection("finger2_l1", 2), -1);
  assert.equal(bendDirection("thumb_l3", 2), -1);
  assert.equal(bendDirection("finger2_r1", 2), 1);
  assert.equal(bendDirection("knee_l", 0), 1);
  // Shown ranges run from 0 (straight) upward for every bend slider.
  for (const [id, axis] of [["elbow_l", 1], ["elbow_r", 1], ["knee_l", 0], ["knee_r", 0], ["finger1_l2", 2], ["finger1_r2", 2]]) {
    const [min, max] = ULTIMATE_JOINT_LIMITS[id][axis];
    const shown = [min, max].map((value) => bendDirection(id, axis) * value).sort((a, b) => a - b);
    assert.ok(shown[0] <= 0 && shown[0] >= -5 && shown[1] >= 90, `${id}: ${shown}`);
  }
});
