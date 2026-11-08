/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
const { closestSegmentPoints, capsuleClearance, findCapsuleOverlaps, sphereCapsuleContactTarget, clampCapsuleTranslation } = require("../lib/pose/rig-contact-geometry.ts");
const sphere = (center, radius) => ({ a: center, b: center, radius });
const close = (actual, expected, tolerance = 1e-7) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);

test("segment distance handles crossing, parallel and point segments", () => {
  close(closestSegmentPoints([-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0]).distance, 0);
  close(closestSegmentPoints([0, 0, 0], [2, 0, 0], [0, 1, 0], [2, 1, 0]).distance, 1);
  close(closestSegmentPoints([0, 0, 0], [0, 0, 0], [3, 4, 0], [3, 4, 0]).distance, 5);
});
test("overlap reporting respects adjacent-joint exclusions", () => {
  const shapes = [sphere([0, 0, 0], 1), sphere([1, 0, 0], 1), sphere([4, 0, 0], 1)];
  close(capsuleClearance(shapes[0], shapes[1]), -1);
  assert.deepEqual(findCapsuleOverlaps(shapes), [{ first: 0, second: 1, penetration: 1 }]);
  assert.deepEqual(findCapsuleOverlaps(shapes, [[1, 0]]), []);
});
test("contact target is tangent even when current point lies on capsule axis", () => {
  const target = { a: [0, -2, 0], b: [0, 2, 0], radius: 1 };
  const result = sphereCapsuleContactTarget([0, 0, 0], 0.5, target, [0, 1, 0]);
  assert.equal(result.ok, true);
  close(capsuleClearance(sphere(result.center, 0.5), target), 0);
  assert.equal(sphereCapsuleContactTarget([0, 0, 0], 1, target, [0, 0, 0]).ok, false);
});
test("translation cannot tunnel through thin stationary proxy", () => {
  const moving = sphere([-5, 0, 0], 0.25), obstacle = sphere([0, 0, 0], 0.1);
  const result = clampCapsuleTranslation(moving, [10, 0, 0], [obstacle]);
  assert.equal(result.status, "contact");
  assert.ok(result.fraction < 0.5);
  const shifted = sphere([moving.a[0] + result.translation[0], 0, 0], moving.radius);
  assert.ok(capsuleClearance(shifted, obstacle) >= -1e-8);
});
test("blocked starts and iteration exhaustion are explicit", () => {
  assert.equal(clampCapsuleTranslation(sphere([0, 0, 0], 1), [1, 0, 0], [sphere([0, 0, 0], 1)]).status, "initial-overlap");
  assert.equal(clampCapsuleTranslation(sphere([-5, 0, 0], 1), [10, 0, 0], [sphere([0, 0, 0], 1)], 1).status, "iteration-limit");
  assert.throws(() => capsuleClearance(sphere([0, 0, 0], -1), sphere([0, 0, 0], 1)));
});
