/* eslint-disable @typescript-eslint/no-require-imports -- Test the app's TypeScript module directly. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
};
const { solveTwoBoneIk } = require("../lib/pose/two-bone-ik.ts");
const norm = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const base = { root: [0, 0, 0], target: [0, -1, 0], upperLength: 1, lowerLength: 1, bendDirection: [0, 0, -1] };

test("solves a reachable knee toward the preferred bend direction", () => {
  const r = solveTwoBoneIk(base);
  near(norm(base.root, r.joint), 1);
  near(norm(r.joint, r.end), 1);
  near(norm(base.target, r.end), 0);
  assert.ok(r.joint[2] < 0);
  assert.equal(r.targetReachable, true);
});

test("mirrored bend direction yields mirrored joint without changing target", () => {
  const a = solveTwoBoneIk(base);
  const b = solveTwoBoneIk({ ...base, bendDirection: [0, 0, 1] });
  near(a.joint[2], -b.joint[2]);
  assert.deepEqual(a.end, b.end);
});

test("clamps beyond reach and at the maximum bend", () => {
  const far = solveTwoBoneIk({ ...base, target: [0, -5, 0] });
  near(norm(base.root, far.end), 2);
  near(far.bendRadians, 0);
  assert.equal(far.targetReachable, false);
  const close = solveTwoBoneIk({ ...base, target: [0, -0.1, 0], maxBendRadians: Math.PI / 2 });
  near(close.bendRadians, Math.PI / 2);
  near(norm(base.root, close.joint), 1);
  near(norm(close.joint, close.end), 1);
  assert.equal(close.targetReachable, false);
});

test("singular target and parallel bend remain finite and preserve limb lengths", () => {
  for (const input of [{ ...base, target: [0, 0, 0] }, { ...base, bendDirection: [0, -2, 0] }]) {
    const r = solveTwoBoneIk(input);
    assert.ok([...r.joint, ...r.end, r.bendRadians].every(Number.isFinite));
    near(norm(input.root, r.joint), 1);
    near(norm(r.joint, r.end), 1);
  }
});

test("rejects invalid values", () => {
  assert.throws(() => solveTwoBoneIk({ ...base, upperLength: 0 }), RangeError);
  assert.throws(() => solveTwoBoneIk({ ...base, maxBendRadians: Math.PI + 1 }), RangeError);
  assert.throws(() => solveTwoBoneIk({ ...base, target: [NaN, 0, 0] }), RangeError);
});
