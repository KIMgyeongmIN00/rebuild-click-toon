/* eslint-disable @typescript-eslint/no-require-imports */
// Pure boundary tests: no image, model, network, or external service involved.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } },
).outputText, filename);

const { protectLandmarkCandidates } = require("../lib/pose/landmark-candidate-adapter.ts");
const { ULTIMATE_RIG_VERSION, LEGACY_RIG_VERSION } = require("../lib/pose/ultimate-rig.ts");
const input = () => ({
  coordinateSystem: "normalized-image",
  rigVersion: ULTIMATE_RIG_VERSION,
  candidateRigVersion: ULTIMATE_RIG_VERSION,
  currentBones: { arm: [1, 2, 3], elbow: [4, 5, 6], hand: [7, 8, 9] },
  landmarks: [
    { id: "shoulder", x: 0.2, y: 0.4, z: 0, visibility: 0.9 },
    { id: "elbow", x: 0.3, y: 0.5, z: -0.1, visibility: 0.8 },
    { id: "wrist", x: 0.4, y: 0.6, z: -0.2, visibility: 0.2 },
  ],
  candidates: [
    { jointId: "arm", rotation: [0.1, 0.2, 0.3], requiredLandmarks: ["shoulder", "elbow"] },
    { jointId: "elbow", rotation: [0.4, 0.5, 0.6], requiredLandmarks: ["elbow", "wrist"], dependsOn: ["arm"] },
    { jointId: "hand", rotation: [0.7, 0.8, 0.9], requiredLandmarks: ["shoulder"], dependsOn: ["elbow"] },
  ],
  minimumVisibility: 0.5,
});

test("accepts actual Ultimate and legacy rig versions without weakening joint IDs", () => {
  const value = input();
  assert.equal(value.rigVersion, "ultimate-bony/v1");
  assert.deepEqual(protectLandmarkCandidates(value).accepted, ["arm"]);
  value.rigVersion = LEGACY_RIG_VERSION;
  value.candidateRigVersion = LEGACY_RIG_VERSION;
  assert.deepEqual(protectLandmarkCandidates(value).accepted, ["arm"]);
  value.candidates[0].jointId = "arm/unsafe";
  assert.throws(() => protectLandmarkCandidates(value));
});

test("accepts confident candidates but preserves low-confidence joints and their dependants", () => {
  const value = input();
  const before = structuredClone(value);
  const result = protectLandmarkCandidates(value);
  assert.deepEqual(result.bones, { arm: [0.1, 0.2, 0.3], elbow: [4, 5, 6], hand: [7, 8, 9] });
  assert.deepEqual(result.accepted, ["arm"]);
  assert.deepEqual(result.rejected, [
    { jointId: "elbow", reason: "low-visibility" },
    { jointId: "hand", reason: "unsafe-dependency" },
  ]);
  assert.deepEqual(value, before);
});

test("missing landmark or visibility never overwrites an existing joint", () => {
  const missing = input();
  missing.landmarks = [];
  assert.equal(protectLandmarkCandidates(missing).rejected[0].reason, "missing-landmark");
  assert.deepEqual(protectLandmarkCandidates(missing).bones, missing.currentBones);
  const invisible = input();
  delete invisible.landmarks[0].visibility;
  assert.equal(protectLandmarkCandidates(invisible).rejected[0].reason, "missing-visibility");
});

test("cycles and unknown dependencies fail closed", () => {
  const value = input();
  value.candidates[0].dependsOn = ["hand"];
  assert.deepEqual(protectLandmarkCandidates(value).accepted, []);
  value.candidates[0].dependsOn = ["not-provided"];
  assert.deepEqual(protectLandmarkCandidates(value).accepted, []);
});

test("does not invent entries for rejected joints and accepts a threshold boundary", () => {
  const value = input();
  delete value.currentBones.elbow;
  assert.equal(Object.hasOwn(protectLandmarkCandidates(value).bones, "elbow"), false);
  value.landmarks[2].visibility = 0.5;
  assert.deepEqual(protectLandmarkCandidates(value).accepted, ["arm", "elbow", "hand"]);
});

test("rejects malformed coordinates, invalid threshold, duplicate IDs and rig mismatches", () => {
  for (const mutate of [
    (v) => { v.landmarks[0].x = NaN; },
    (v) => { v.landmarks[0].y = 2; },
    (v) => { v.landmarks[0].z = Infinity; },
    (v) => { v.minimumVisibility = -0.1; },
    (v) => { delete v.minimumVisibility; },
    (v) => { v.candidates[0].rotation[0] = Infinity; },
    (v) => { v.landmarks.push(v.landmarks[0]); },
    (v) => { v.candidates.push(v.candidates[0]); },
    (v) => { v.candidateRigVersion = "old"; },
    (v) => { v.rigVersion = "../v1"; },
    (v) => { v.candidates[0].jointId = "__proto__"; },
    (v) => { v.coordinateSystem = "unknown"; },
  ]) {
    const value = input();
    mutate(value);
    assert.throws(() => protectLandmarkCandidates(value));
  }
});
