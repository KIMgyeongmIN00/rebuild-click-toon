/* eslint-disable @typescript-eslint/no-require-imports -- Compile TypeScript for node:test. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);

const { DUO_PRESETS } = require("../components/pose-editor/duo-presets.ts");
const { ULTIMATE_DUO_PRESETS } = require("../components/pose-editor/ultimate-duo-presets.ts");
const { ultimateRigPoseSchema } = require("../lib/pose/ultimate-rig.ts");
const { clampUltimateRotation } = require("../lib/pose/ultimate-rig-limits.ts");

test("all existing scene choices have unique new-rig compositions", () => {
  assert.deepEqual(ULTIMATE_DUO_PRESETS.map((p) => p.id), DUO_PRESETS.map((p) => p.id));
  assert.equal(new Set(ULTIMATE_DUO_PRESETS.map((p) => p.id)).size, DUO_PRESETS.length);
  assert.equal(new Set(ULTIMATE_DUO_PRESETS.map((p) => JSON.stringify([p.left, p.right]))).size, DUO_PRESETS.length);
});

test("both figures use valid, bounded Ultimate Bony joint rotations", () => {
  for (const preset of ULTIMATE_DUO_PRESETS) for (const figure of [preset.left, preset.right]) {
    assert.equal(ultimateRigPoseSchema.safeParse(figure.pose).success, true, preset.id);
    assert.equal(figure.position.length, 3);
    assert.ok([...figure.position, figure.rotationY].every(Number.isFinite));
    for (const [id, rotation] of Object.entries(figure.pose.joints)) assert.deepEqual(clampUltimateRotation(id, rotation), rotation, `${preset.id}: ${id}`);
  }
});
