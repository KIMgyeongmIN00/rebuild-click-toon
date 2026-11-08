/* eslint-disable @typescript-eslint/no-require-imports -- Compile TypeScript for node:test. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
};

const { DEFAULT_POSE, figureSchema, parsePoseState } = require("../types/pose.ts");
const { createUltimateRigPose } = require("../lib/pose/ultimate-rig.ts");

test("new default has an independent, explicitly versioned rig pose", () => {
  assert.deepEqual(DEFAULT_POSE.figures[0].ultimateRigPose, createUltimateRigPose());
  assert.deepEqual(parsePoseState(JSON.parse(JSON.stringify(DEFAULT_POSE))), DEFAULT_POSE);
});

test("saved figures preserve legacy bones without inventing rig coordinates", () => {
  const bones = { elbow_l: [0.1, 0.2, 0.3] };
  const saved = { ...DEFAULT_POSE, figures: [{ id: "legacy", bones }] };
  const parsed = parsePoseState(saved);
  assert.deepEqual(parsed.figures[0].bones, bones);
  assert.equal(Object.hasOwn(parsed.figures[0], "ultimateRigPose"), false);

  const flat = parsePoseState({ modelId: "skinned-v2", bones, rootPosition: [1, 0, 2] });
  assert.deepEqual(flat.figures[0].bones, bones);
  assert.deepEqual(flat.figures[0].position, [1, 0, 2]);
  assert.equal(Object.hasOwn(flat.figures[0], "ultimateRigPose"), false);
});

test("figure rig pose round-trips and rejects invalid rig data", () => {
  const rig = createUltimateRigPose();
  rig.joints.elbow_l = [0, -0.5, 0];
  const saved = { ...DEFAULT_POSE, figures: [{ ...DEFAULT_POSE.figures[0], ultimateRigPose: rig }] };
  assert.deepEqual(parsePoseState(JSON.parse(JSON.stringify(saved))).figures[0].ultimateRigPose, rig);
  assert.equal(figureSchema.safeParse({ id: "bad", ultimateRigPose: { ...rig, rigVersion: "skinned-v3" } }).success, false);
});
