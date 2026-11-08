/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
};
const { captureFrame, frameCoordinates } = require("../lib/pose/capture-frame.ts");

test("landscape editor crops portrait output and maps coordinates consistently", () => {
  assert.deepEqual(captureFrame(1200, 800, 3 / 4), { x: 300, y: 0, width: 600, height: 800 });
  assert.deepEqual(frameCoordinates(0.25, 0, 1200, 800, 3 / 4), { x: 0, y: 0 });
  assert.deepEqual(frameCoordinates(0.75, 1, 1200, 800, 3 / 4), { x: 1, y: 1 });
  assert.ok(frameCoordinates(0.1, 0.5, 1200, 800, 3 / 4).x < 0);
});

test("portrait editor crops landscape output and preserves center", () => {
  assert.deepEqual(captureFrame(800, 1200, 4 / 3), { x: 0, y: 300, width: 800, height: 600 });
  assert.deepEqual(frameCoordinates(0.5, 0.5, 800, 1200, 4 / 3), { x: 0.5, y: 0.5 });
  assert.ok(frameCoordinates(0.5, 0.1, 800, 1200, 4 / 3).y < 0);
});

test("equal aspect, fractional dimensions and invalid input", () => {
  assert.deepEqual(captureFrame(800, 600, 4 / 3), { x: 0, y: 0, width: 800, height: 600 });
  const frame = captureFrame(901, 601, 3 / 4);
  assert.ok(Math.abs(frame.width / frame.height - 3 / 4) < 1e-12);
  assert.throws(() => captureFrame(0, 100, 1));
  assert.throws(() => captureFrame(100, 100, NaN));
});
