/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 } }).outputText, filename);
const { referenceFigureHeight, referenceFigureSnapshot } = require("../lib/pose/reference-preview.ts");
const figure = { id: "one", position: [2, 0.25, -1], scale: 2, ultimateRigPose: { joints: {} } };

test("support estimates map to scaled, bounded heights without altering the figure", () => {
  assert.equal(referenceFigureHeight(figure, { support: "grounded", clearanceRatio: 0 }), 0);
  assert.equal(referenceFigureHeight(figure, { support: "unknown", clearanceRatio: null }), 0.25);
  assert.equal(referenceFigureHeight(figure, { support: "airborne", clearanceRatio: 0.1 }), 0.34);
  assert.equal(referenceFigureHeight(figure, { support: "airborne", clearanceRatio: 1 }), 1.5);
  assert.deepEqual(figure.position, [2, 0.25, -1]);
});

test("pose, position, and scale changes invalidate the preview snapshot", () => {
  const base = referenceFigureSnapshot(figure);
  assert.notEqual(referenceFigureSnapshot({ ...figure, position: [2, 0.5, -1] }), base);
  assert.notEqual(referenceFigureSnapshot({ ...figure, position: [3, 0.25, -1] }), base);
  assert.notEqual(referenceFigureSnapshot({ ...figure, scale: 1 }), base);
  assert.notEqual(referenceFigureSnapshot({ ...figure, ultimateRigPose: { joints: { head: [0, 0, 1] } } }), base);
});
