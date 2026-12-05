/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loader compiles the app's TS modules for node:test. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
};
const { HEAD_CHAIN, chainFor, distributeChainRotation } = require("../lib/pose/head-chain.ts");
const { ULTIMATE_JOINT_LIMITS } = require("../lib/pose/ultimate-rig-limits.ts");

const rad = (degrees) => degrees * Math.PI / 180;
const deg = (radians) => Math.round(radians * 180 / Math.PI * 1000) / 1000;
const rest = { head: [0, 0, 0], neck1: [0, 0, 0], neck: [0, 0, 0] };
const degreesOf = (result) => Object.fromEntries(Object.entries(result).map(([id, r]) => [id, r.map(deg)]));
const run = (start, axis, degrees) => degreesOf(distributeChainRotation(HEAD_CHAIN, start, axis, rad(degrees)));
/** Total turn of the chain on one axis, in degrees: the head's direction relative to the chest. */
const total = (result, axis) => HEAD_CHAIN.reduce((sum, id) => sum + result[id][axis], 0);

test("only the head ring of the head chain hands overflow on", () => {
  assert.deepEqual([...HEAD_CHAIN], ["head", "neck1", "neck"]);
  assert.equal(chainFor("head"), HEAD_CHAIN);
  assert.equal(chainFor("neck"), null);
  assert.equal(chainFor("elbow_l"), null);
  // The rule assumes the three joints share one range (lib/pose/ultimate-rig-limits.ts).
  for (const id of HEAD_CHAIN) assert.deepEqual(ULTIMATE_JOINT_LIMITS[id], [[-15, 20], [-30, 30], [-15, 15]]);
});

test("below the head limit only the head turns", () => {
  assert.deepEqual(run(rest, 1, 25), { head: [0, 25, 0], neck1: [0, 0, 0], neck: [0, 0, 0] });
  assert.deepEqual(run(rest, 0, -10), { head: [-10, 0, 0], neck1: [0, 0, 0], neck: [0, 0, 0] });
});

test("exactly at the limit the parents stay put", () => {
  assert.deepEqual(run(rest, 1, 30), { head: [0, 30, 0], neck1: [0, 0, 0], neck: [0, 0, 0] });
  assert.deepEqual(run(rest, 0, 20), { head: [20, 0, 0], neck1: [0, 0, 0], neck: [0, 0, 0] });
});

test("overflow fills neck1, then neck, and stops at the sum of the ranges", () => {
  assert.deepEqual(run(rest, 1, 45), { head: [0, 30, 0], neck1: [0, 15, 0], neck: [0, 0, 0] });
  assert.deepEqual(run(rest, 1, 75), { head: [0, 30, 0], neck1: [0, 30, 0], neck: [0, 15, 0] });
  assert.deepEqual(run(rest, 1, 500), { head: [0, 30, 0], neck1: [0, 30, 0], neck: [0, 30, 0] });
  assert.deepEqual(run(rest, 1, -500), { head: [0, -30, 0], neck1: [0, -30, 0], neck: [0, -30, 0] });
  // Look up (X+) and down (X-) use the asymmetric -15..+20 range.
  assert.equal(total(run(rest, 0, 500), 0), 60);
  assert.equal(total(run(rest, 0, -500), 0), -45);
});

test("a parent already bent only gives its remaining room", () => {
  const bent = { head: [0, 0, 0], neck1: [0, rad(20), 0], neck: [0, rad(-10), 0] };
  assert.deepEqual(run(bent, 1, 60), { head: [0, 30, 0], neck1: [0, 30, 0], neck: [0, 10, 0] });
  // A parent already past its limit (limits were off) has no room and is not snapped back.
  const over = { head: [0, 0, 0], neck1: [0, rad(45), 0], neck: [0, 0, 0] };
  assert.deepEqual(run(over, 1, 40), { head: [0, 30, 0], neck1: [0, 45, 0], neck: [0, 10, 0] });
});

test("dragging back from the start pose unwinds the parents first, without jumps", () => {
  const start = rest;
  const forward = run(start, 1, 70);
  assert.deepEqual(forward, { head: [0, 30, 0], neck1: [0, 30, 0], neck: [0, 10, 0] });
  // The same drag moving back: neck lets go first, then neck1, then the head.
  assert.deepEqual(run(start, 1, 65), { head: [0, 30, 0], neck1: [0, 30, 0], neck: [0, 5, 0] });
  assert.deepEqual(run(start, 1, 50), { head: [0, 30, 0], neck1: [0, 20, 0], neck: [0, 0, 0] });
  assert.deepEqual(run(start, 1, 10), { head: [0, 10, 0], neck1: [0, 0, 0], neck: [0, 0, 0] });
  // Continuous in the drag amount: a 0.1 degree step never moves the chain more than 0.1 degrees.
  let previous = total(run(start, 1, -120), 1);
  for (let d = -119.9; d <= 120; d += 0.1) {
    const now = total(run(start, 1, d), 1);
    assert.ok(Math.abs(now - previous) <= 0.1001, `jump at ${d}`);
    previous = now;
  }
});

test("zero extra returns the drag-start pose exactly, bent parents included", () => {
  const start = { head: [rad(5), rad(-12), rad(3)], neck1: [rad(-4), rad(25), 0], neck: [0, rad(-30), rad(10)] };
  assert.deepEqual(distributeChainRotation(HEAD_CHAIN, start, 1, 0), start);
  assert.deepEqual(distributeChainRotation(HEAD_CHAIN, rest, 2, 0), rest);
});

test("axes are independent: other channels of every joint are left alone", () => {
  const start = { head: [rad(10), 0, rad(-5)], neck1: [rad(-3), 0, rad(7)], neck: [rad(2), 0, rad(-1)] };
  const result = run(start, 1, 80);
  assert.deepEqual(result, { head: [10, 30, -5], neck1: [-3, 30, 7], neck: [2, 20, -1] });
  // Z (tilt) overflow only touches Z.
  assert.deepEqual(run(rest, 2, -40), { head: [0, 0, -15], neck1: [0, 0, -15], neck: [0, 0, -10] });
});

test("the head keeps today's single-joint clamp", () => {
  // A head already outside its range (limits were off) snaps as before; the push goes on to the neck.
  const outside = { head: [0, rad(40), 0], neck1: [0, 0, 0], neck: [0, 0, 0] };
  assert.deepEqual(run(outside, 1, 10), { head: [0, 30, 0], neck1: [0, 10, 0], neck: [0, 0, 0] });
  // Missing joints are treated as the rest pose; a non-finite drag is rejected.
  assert.deepEqual(run({}, 1, 40), { head: [0, 30, 0], neck1: [0, 10, 0], neck: [0, 0, 0] });
  assert.throws(() => distributeChainRotation(HEAD_CHAIN, rest, 0, NaN));
});

test("reach before and after: head yaw ±30 -> ±90, pitch -15..+20 -> -45..+60, tilt ±15 -> ±45", () => {
  const before = (axis, sign) => ULTIMATE_JOINT_LIMITS.head[axis][sign > 0 ? 1 : 0];
  const after = (axis, sign) => total(run(rest, axis, sign * 1000), axis);
  assert.deepEqual([before(1, -1), before(1, 1), after(1, -1), after(1, 1)], [-30, 30, -90, 90]);
  assert.deepEqual([before(0, -1), before(0, 1), after(0, -1), after(0, 1)], [-15, 20, -45, 60]);
  assert.deepEqual([before(2, -1), before(2, 1), after(2, -1), after(2, 1)], [-15, 15, -45, 45]);
});

test("the chain turns the face like one big head turn (gaze matches the capture)", () => {
  const THREE = require("three");
  // Neck → Neck1 → Head with the asset's rest offsets and identity rest rotations (ultimate-bony.glb).
  const build = (rotations) => {
    const chest = new THREE.Object3D();
    const neck = new THREE.Object3D(); neck.position.set(0, 0.4351, 0); chest.add(neck);
    const neck1 = new THREE.Object3D(); neck1.position.set(0, 0.219, 0.033); neck.add(neck1);
    const head = new THREE.Object3D(); head.position.set(0, 0.219, 0.033); neck1.add(head);
    for (const [object, id] of [[neck, "neck"], [neck1, "neck1"], [head, "head"]]) object.rotation.set(...rotations[id], "XYZ");
    chest.updateMatrixWorld(true);
    return head.getWorldQuaternion(new THREE.Quaternion());
  };
  // The face looks along +Z in the rest pose.
  const gaze = (q) => new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  for (const [axis, degrees, expected] of [[1, 75, 75], [1, -500, -90], [0, 50, 50], [0, -500, -45], [2, 40, 40]]) {
    const result = distributeChainRotation(HEAD_CHAIN, rest, axis, rad(degrees));
    const single = [0, 0, 0]; single[axis] = rad(expected);
    const angle = build(result).angleTo(new THREE.Quaternion().setFromEuler(new THREE.Euler(...single, "XYZ")));
    assert.ok(angle < 1e-9, `axis ${axis} ${degrees}°: chain and single turn differ by ${angle}`);
  }
  // Yaw +: the face turns toward +X; pitch + (X): the face tips toward -Y (looks down).
  assert.ok(gaze(build(distributeChainRotation(HEAD_CHAIN, rest, 1, rad(60)))).x > 0.8);
  assert.ok(gaze(build(distributeChainRotation(HEAD_CHAIN, rest, 0, rad(50)))).y < -0.7);
});
