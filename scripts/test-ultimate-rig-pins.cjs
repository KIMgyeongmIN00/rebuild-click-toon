/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript directly in node:test. */
// Hand/foot pins (lib/pose/ultimate-rig-pins.ts) on the real GLB hierarchy: node --test scripts/test-ultimate-rig-pins.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
const THREE = require("three");
require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 } }).outputText, filename);
};
const { capturePin, pinWorld, pinFromWorld, pinOffset, samePin, solvePins, chainKey, withoutPins, NO_PINS } = require("../lib/pose/ultimate-rig-pins.ts");
const { ULTIMATE_JOINTS } = require("../lib/pose/ultimate-rig.ts");
const { ULTIMATE_JOINT_LIMITS } = require("../lib/pose/ultimate-rig-limits.ts");
const raw = fs.readFileSync("public/models/ultimate-bony.glb");
const gltf = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)).toString());

/** A workroom figure: the root group (position, turn, scale) holding the asset's bones. */
function makeFigure() {
  const nodes = gltf.nodes.map((node) => {
    const object = new THREE.Object3D();
    object.name = node.name ?? "";
    if (node.translation) object.position.fromArray(node.translation);
    if (node.rotation) object.quaternion.fromArray(node.rotation);
    if (node.scale) object.scale.fromArray(node.scale);
    return object;
  });
  gltf.nodes.forEach((node, index) => (node.children ?? []).forEach((child) => nodes[index].add(nodes[child])));
  const root = new THREE.Group();
  root.position.set(0.3, 0, -0.2);
  root.rotation.y = -0.4;
  root.scale.setScalar(1.1);
  const model = new THREE.Group();
  model.scale.setScalar(0.17);
  for (const index of gltf.scenes[gltf.scene ?? 0].nodes) model.add(nodes[index]);
  root.add(model);
  root.updateMatrixWorld(true);
  return root;
}
const bone = (root, id) => root.getObjectByName(ULTIMATE_JOINTS[id].node);
const inLimits = (id, r) => r.every((angle, axis) => {
  const [min, max] = ULTIMATE_JOINT_LIMITS[id][axis];
  return angle >= min * Math.PI / 180 - 1e-9 && angle <= max * Math.PI / 180 + 1e-9;
});

test("a pin round-trips through world space and survives moving the whole figure", () => {
  const root = makeFigure();
  bone(root, "ankle_r").rotation.set(0.2, 0.1, 0);
  root.updateMatrixWorld(true);
  const pin = capturePin(root, "ankle_r");
  const world = pinWorld(root, pin);
  assert.ok(world.position.distanceTo(bone(root, "ankle_r").getWorldPosition(new THREE.Vector3())) < 1e-9);
  assert.ok(samePin(pinFromWorld(root, world), pin));
  // The pin lives in the root's frame: moving the figure carries it, the limb needs no solving.
  root.position.x += 1;
  root.rotation.y += 0.5;
  assert.ok(pinOffset(root, "ankle_r", pin).distance < 1e-9);
});

test("turning the hips re-solves a pinned foot back onto its pin, inside the limits", () => {
  const root = makeFigure();
  bone(root, "knee_l").rotation.x = 0.5;
  bone(root, "hip_l").rotation.x = -0.3;
  root.updateMatrixWorld(true);
  const pins = { ankle_l: capturePin(root, "ankle_l") };
  const before = chainKey(root, "ankle_l");
  bone(root, "root").rotation.set(0.1, 0.12, 0.05);
  root.updateMatrixWorld(true);
  assert.ok(pinOffset(root, "ankle_l", pins.ankle_l).distance > 0.01, "the hips moved the foot off its pin");
  assert.equal(chainKey(root, "ankle_l"), before, "the leg's own angles did not change: a re-solve, not a pin move");
  const { rotations, missed } = solvePins(root, pins, { enforceLimits: true });
  assert.deepEqual(missed, []);
  const offset = pinOffset(root, "ankle_l", pins.ankle_l);
  assert.ok(offset.distance < 0.01, `foot back on its pin (${offset.distance})`);
  assert.ok(offset.angle < 0.05, `foot keeps its turn (${offset.angle} rad)`);
  for (const id of ["hip_l", "knee_l", "ankle_l"]) assert.ok(rotations[id] && inLimits(id, rotations[id]), id);
  assert.notEqual(chainKey(root, "ankle_l"), before);
});

test("lowering the hips with both feet pinned bends the knees; a pin out of reach is reported", () => {
  const root = makeFigure();
  const pins = { ankle_l: capturePin(root, "ankle_l"), ankle_r: capturePin(root, "ankle_r") };
  const world = { ankle_l: pinWorld(root, pins.ankle_l), ankle_r: pinWorld(root, pins.ankle_r) };
  root.position.y -= 0.25;
  root.updateMatrixWorld(true);
  const squat = solvePins(root, pins, { enforceLimits: true, world });
  assert.deepEqual(squat.missed, []);
  assert.ok(bone(root, "knee_l").rotation.x > 0.3 && bone(root, "knee_r").rotation.x > 0.3, "knees bend");
  // Raised a meter: the legs cannot reach the floor pins.
  root.position.y += 1.25;
  root.updateMatrixWorld(true);
  assert.deepEqual(solvePins(root, pins, { enforceLimits: true, world }).missed.sort(), ["ankle_l", "ankle_r"]);
});

test("lowering the hips past the ankle's bend reports the feet that cannot stay flat", () => {
  const root = makeFigure();
  const pins = { ankle_l: capturePin(root, "ankle_l"), ankle_r: capturePin(root, "ankle_r") };
  const world = { ankle_l: pinWorld(root, pins.ankle_l), ankle_r: pinWorld(root, pins.ankle_r) };
  root.position.y -= 0.05;
  root.updateMatrixWorld(true);
  assert.deepEqual(solvePins(root, pins, { enforceLimits: true, world }).turned, [], "a shallow squat keeps the feet flat");
  root.position.y -= 0.35;
  root.updateMatrixWorld(true);
  const deep = solvePins(root, pins, { enforceLimits: true, world });
  assert.deepEqual(deep.missed, []);
  assert.deepEqual(deep.turned.sort(), ["ankle_l", "ankle_r"], "the ankle limit tips the feet");
  assert.deepEqual(solvePins(root, pins, { enforceLimits: false, world }).turned, [], "without limits the feet stay flat");
});

test("withoutPins drops only the named figures and keeps the same map when nothing changes", () => {
  const map = { a: { wrist_l: { position: [0, 0, 0], quaternion: [0, 0, 0, 1] } }, b: {} };
  assert.equal(withoutPins(map, ["c"]), map);
  assert.deepEqual(Object.keys(withoutPins(map, ["a"])), ["b"]);
  assert.deepEqual(NO_PINS, {});
});
