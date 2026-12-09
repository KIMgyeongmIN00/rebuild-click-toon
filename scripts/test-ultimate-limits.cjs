/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loader compiles the app's TS modules for node:test. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
};
const { ULTIMATE_JOINTS } = require("../lib/pose/ultimate-rig.ts");
const { ULTIMATE_JOINT_LIMITS, clampUltimateRotation } = require("../lib/pose/ultimate-rig-limits.ts");

test("all 54 joints have finite bounds containing the rest pose", () => {
  assert.equal(Object.keys(ULTIMATE_JOINTS).length, 54);
  assert.deepEqual(Object.keys(ULTIMATE_JOINT_LIMITS).sort(), Object.keys(ULTIMATE_JOINTS).sort());
  for (const axes of Object.values(ULTIMATE_JOINT_LIMITS)) {
    assert.equal(axes.length, 3);
    for (const [min, max] of axes) {
      assert.ok(Number.isFinite(min) && Number.isFinite(max) && min <= 0 && max >= 0);
    }
  }
});

test("clamp uses radians and blocks reverse knees and elbows", () => {
  assert.deepEqual(clampUltimateRotation("knee_l", [-1, 1, 1]), [0, 0, 0]);
  assert.deepEqual(clampUltimateRotation("elbow_l", [0, 1, 1]), [0, 0, 0]);
  assert.deepEqual(clampUltimateRotation("elbow_r", [0, -1, 1]), [0, 0, 0]);
  assert.equal(clampUltimateRotation("knee_r", [10, 0, 0])[0], 145 * Math.PI / 180);
  assert.throws(() => clampUltimateRotation("head", [NaN, 0, 0]));
});

test("toes lift 60 and curl 30 on X only; clavicles reach about ±30", () => {
  const rad = (deg) => deg * Math.PI / 180;
  for (const id of ["toes_l", "toes_r"]) {
    assert.deepEqual(clampUltimateRotation(id, [-2, 1, 1]), [rad(-60), 0, 0]);
    assert.equal(clampUltimateRotation(id, [2, 0, 0])[0], rad(30));
  }
  for (const id of ["clavicle_l", "clavicle_r"]) {
    assert.deepEqual(clampUltimateRotation(id, [1, 1, -1]), [rad(20), rad(30), rad(-30)]);
  }
});
