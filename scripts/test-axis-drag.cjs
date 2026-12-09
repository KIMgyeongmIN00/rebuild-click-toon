/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript directly in node:test. */
// W mode axis arrows (lib/pose/axis-drag.ts): node --test scripts/test-axis-drag.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 } }).outputText, filename);
};
const { axisParameter, segmentDistance } = require("../lib/pose/axis-drag.ts");

test("the nearest point of the axis to the pointer's ray", () => {
  // Camera on +Z looking down -Z; the X axis through (0, 1, 0).
  assert.ok(Math.abs(axisParameter([0.3, 1, 5], [0, 0, -1], [0, 1, 0], [1, 0, 0]) - 0.3) < 1e-12);
  // The ray passes above the axis: only the X part counts (one axis only).
  assert.ok(Math.abs(axisParameter([-0.4, 1.7, 5], [0, 0, -1], [0, 1, 0], [1, 0, 0]) + 0.4) < 1e-12);
  // A slanted ray toward the Y axis.
  const t = axisParameter([0, 0, 5], [0, 0.2, -1], [0, 0, 0], [0, 1, 0]);
  assert.ok(Math.abs(t - 1) < 1e-9, `${t}`);
});

test("an axis seen end-on cannot be dragged", () => {
  assert.equal(axisParameter([0, 0, 5], [0, 0, -1], [0, 0, 0], [0, 0, 1]), null);
  assert.equal(axisParameter([0, 0, 5], [0, 0.02, -1], [0, 0, 0], [0, 0, 1]), null);
  assert.equal(axisParameter([0, 0, 5], [0, 0, 0], [0, 0, 0], [1, 0, 0]), null);
});

test("pixel distance to an arrow segment", () => {
  assert.equal(segmentDistance(5, 3, 0, 0, 10, 0), 3);
  assert.equal(segmentDistance(-4, 3, 0, 0, 10, 0), 5);
  assert.equal(segmentDistance(1, 1, 0, 0, 0, 0), Math.SQRT2);
});
