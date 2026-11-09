/* eslint-disable @typescript-eslint/no-require-imports -- Node's test loader compiles TypeScript. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
};
const { PRESETS } = require("../components/pose-editor/presets.ts");
const { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } = require("../lib/pose/ultimate-rig-presets.ts");
const { ULTIMATE_JOINT_LIMITS } = require("../lib/pose/ultimate-rig-limits.ts");
const { ultimateRigPoseSchema } = require("../lib/pose/ultimate-rig.ts");

test("all legacy built-ins have a separately authored new-rig counterpart", () => {
  assert.deepEqual(ULTIMATE_RIG_PRESETS.map((p) => p.id), PRESETS.map((p) => p.id));
  assert.equal(new Set(ULTIMATE_RIG_PRESETS.map((p) => p.id)).size, ULTIMATE_RIG_PRESETS.length);
});
test("all new-rig poses parse, are unique, and stay within joint limits", () => {
  const signatures = new Set();
  for (const preset of ULTIMATE_RIG_PRESETS) {
    for (const [id, rotation] of Object.entries(preset.joints)) rotation.forEach((value, axis) => {
      const [min, max] = ULTIMATE_JOINT_LIMITS[id][axis];
      assert.ok(value >= min && value <= max, `authored pose exceeds limits: ${preset.id} ${id} ${axis}`);
    });
    const pose = ultimatePoseForPreset(preset);
    assert.ok(ultimateRigPoseSchema.safeParse(pose).success, preset.id);
    const signature = JSON.stringify(pose.joints);
    assert.ok(!signatures.has(signature), `duplicate ${preset.id}`);
    signatures.add(signature);
    for (const [id, rotation] of Object.entries(pose.joints)) rotation.forEach((value, axis) => {
      const [min, max] = ULTIMATE_JOINT_LIMITS[id][axis];
      assert.ok(value >= min * Math.PI / 180 - 1e-10 && value <= max * Math.PI / 180 + 1e-10, `${preset.id} ${id} ${axis}`);
    });
  }
});
test("preset application replaces prior joints and returns independent copies", () => {
  const preset = ULTIMATE_RIG_PRESETS.find((p) => p.id === "base");
  const first = ultimatePoseForPreset(preset);
  const second = ultimatePoseForPreset(preset);
  first.joints.shoulder_l[2] = 0;
  assert.notEqual(first.joints.shoulder_l[2], second.joints.shoulder_l[2]);
  assert.deepEqual(ultimatePoseForPreset(ULTIMATE_RIG_PRESETS[0]).joints, {});
});
