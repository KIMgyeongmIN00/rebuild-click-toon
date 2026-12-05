/* eslint-disable @typescript-eslint/no-require-imports */
// QA-04: the out-of-frame question before generating asks about figures that
// are entirely or mostly outside the output frame, not deliberate waist-down crops.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");

process.chdir(path.resolve(__dirname, ".."));
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.resolve(name.slice(2)) : name, ...args);
};
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } },
).outputText, filename);

const { isFigureOutOfFrame, figuresOutOfFrame } = require("../lib/pose/frame-check.ts");

const fig = (landmarks, x = 0.5, y = 0.5) => ({ x, y, landmarks });
const fullBody = { head: [0.5, 0.1], chest: [0.5, 0.3], hips: [0.5, 0.5], knees: [0.5, 0.7], feet: [0.5, 0.9] };

test("a full body inside the frame is not asked about", () => {
  assert.equal(isFigureOutOfFrame(fig(fullBody)), false);
});

test("a waist-down crop (head and chest inside) is deliberate and not asked about", () => {
  const waistUp = { head: [0.5, 0.2], chest: [0.5, 0.5], hips: [0.5, 0.9], knees: [0.5, 1.3], feet: [0.5, 1.7] };
  assert.equal(isFigureOutOfFrame(fig(waistUp, 0.5, 1.1)), false, "center below the frame used to trigger the old check");
  const chestUp = { head: [0.5, 0.4], chest: [0.5, 0.9], hips: [0.5, 1.4], knees: [0.5, 1.9], feet: [0.5, 2.4] };
  assert.equal(isFigureOutOfFrame(fig(chestUp, 0.5, 1.4)), false);
});

test("a figure entirely outside is asked about", () => {
  const off = Object.fromEntries(Object.entries(fullBody).map(([k, [x, y]]) => [k, [x + 1.2, y]]));
  assert.equal(isFigureOutOfFrame(fig(off, 1.7, 0.5)), true);
});

test("head and hips both outside is mostly outside", () => {
  // Only the legs show at the top of the frame.
  const legsOnly = { head: [0.5, -0.9], chest: [0.5, -0.6], hips: [0.5, -0.2], knees: [0.5, 0.2], feet: [0.5, 0.6] };
  assert.equal(isFigureOutOfFrame(fig(legsOnly, 0.5, -0.2)), true);
  // Half the body past the right edge with the head and hips beyond it.
  const sideways = { head: [1.1, 0.1], chest: [1.05, 0.3], hips: [1.02, 0.5], knees: [0.95, 0.7], feet: [0.9, 0.9] };
  assert.equal(isFigureOutOfFrame(fig(sideways, 1.02, 0.5)), true);
});

test("head cut off but hips inside is not asked about", () => {
  const headCut = { head: [0.5, -0.05], chest: [0.5, 0.15], hips: [0.5, 0.4], knees: [0.5, 0.7], feet: [0.5, 0.95] };
  assert.equal(isFigureOutOfFrame(fig(headCut)), false);
});

test("missing head or hips falls back to the share of known points outside", () => {
  assert.equal(isFigureOutOfFrame(fig({ chest: [0.5, 0.5], knees: [0.5, 1.2], feet: [0.5, 1.5] })), true);
  assert.equal(isFigureOutOfFrame(fig({ chest: [0.5, 0.3], knees: [0.5, 0.7], feet: [0.5, 1.2] })), false);
});

test("an old capture without landmarks keeps the center check", () => {
  assert.equal(isFigureOutOfFrame({ x: 0.5, y: 0.5 }), false);
  assert.equal(isFigureOutOfFrame({ x: 1.2, y: 0.5 }), true);
  assert.equal(isFigureOutOfFrame({ x: 0.5, y: 0.5, landmarks: {} }), false);
});

test("figuresOutOfFrame lists the indexes to name in the question", () => {
  const off = { head: [1.5, 0.1], chest: [1.5, 0.3], hips: [1.5, 0.5] };
  assert.deepEqual(figuresOutOfFrame([fig(fullBody), fig(off, 1.5, 0.5)]), [1]);
  assert.deepEqual(figuresOutOfFrame([fig(fullBody)]), []);
});
