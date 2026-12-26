/* eslint-disable @typescript-eslint/no-require-imports */
// The pose icons rotate without three.js: same results as three's quaternions, and
// no three.js behind the home page's icons: node --test scripts/test-plain-rotation.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");

process.chdir(path.resolve(__dirname, ".."));
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.resolve(name.slice(2)) : name, ...args);
};
const loaded = new Set();
const load = Module._load;
Module._load = function (name, ...args) { loaded.add(name); return load.call(this, name, ...args); };

const { poseSilhouette } = require("../lib/pose/pose-silhouette.ts");
const { jointRotation, rotate } = require("../lib/pose/plain-rotation.ts");
const { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } = require("../lib/pose/ultimate-rig-presets.ts");
const beforeThree = [...loaded];

test("the icons do not load three.js", () => {
  assert.ok(poseSilhouette([{ pose: ultimatePoseForPreset(ULTIMATE_RIG_PRESETS[0]) }]).length === 1);
  assert.deepEqual(beforeThree.filter((name) => /^(three|@react-three)/.test(name)), []);
});

test("joint rotations and rotated vectors match three.js on every preset", () => {
  const { Vector3 } = require("three");
  const { worldQuaternion } = require("../lib/pose/ultimate-rig-semantic-pose.ts");
  const { ULTIMATE_JOINTS } = require("../lib/pose/ultimate-rig.ts");
  for (const preset of ULTIMATE_RIG_PRESETS) {
    const { joints } = ultimatePoseForPreset(preset);
    for (const id of Object.keys(ULTIMATE_JOINTS)) {
      const mine = jointRotation(joints, id), three = worldQuaternion(joints, id);
      const vector = rotate([0.3, -0.8, 0.5], mine), expected = new Vector3(0.3, -0.8, 0.5).applyQuaternion(three).toArray();
      vector.forEach((value, axis) => assert.ok(Math.abs(value - expected[axis]) < 1e-12, `${preset.id} ${id}`));
    }
  }
});
