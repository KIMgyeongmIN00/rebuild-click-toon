/* eslint-disable @typescript-eslint/no-require-imports */
// Home links into the workroom: node --test scripts/test-home-compositions.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { compositionHref, FEATURED_DUO_IDS, RECOMMENDED_POSE_IDS, sceneWithComposition } = require("../lib/pose/home-compositions.ts");
const { DEFAULT_POSE } = require("../types/pose.ts");
const { ULTIMATE_RIG_PRESETS } = require("../lib/pose/ultimate-rig-presets.ts");
const { ULTIMATE_DUO_PRESETS } = require("../components/pose-editor/ultimate-duo-presets.ts");

let ids = 0;
const newId = () => `new-${ids++}`;
const twoFigures = { ...DEFAULT_POSE, figures: [
  { ...DEFAULT_POSE.figures[0], id: "a", characterId: "kai", position: [3, 0.4, 1], rotationY: 1, scale: 1.3 },
  { ...DEFAULT_POSE.figures[0], id: "b", characterId: "mina" },
] };

test("every home card points at a preset that exists", () => {
  assert.equal(RECOMMENDED_POSE_IDS.length, 10);
  for (const id of RECOMMENDED_POSE_IDS) assert.ok(ULTIMATE_RIG_PRESETS.some((preset) => preset.id === id), id);
  for (const id of FEATURED_DUO_IDS) assert.ok(ULTIMATE_DUO_PRESETS.some((preset) => preset.id === id), id);
  assert.equal(compositionHref({ preset: "sit" }), "/workshop?preset=sit");
  assert.equal(compositionHref({ duo: "high_five" }), "/workshop?duo=high_five");
});

test("a single pose keeps the first figure alone at the center", () => {
  const scene = sceneWithComposition(twoFigures, { preset: "squat" }, newId);
  assert.equal(scene.figures.length, 1);
  const [figure] = scene.figures;
  assert.equal(figure.id, "a");
  assert.equal(figure.characterId, "kai");
  assert.equal(figure.scale, 1.3);
  assert.deepEqual(figure.position, [0, 0, 0]);
  assert.ok(Object.keys(figure.ultimateRigPose.joints).length > 0);
  assert.equal(scene.aspect, twoFigures.aspect);
});

test("a 2-person composition keeps both characters, or adds a partner", () => {
  const scene = sceneWithComposition(twoFigures, { duo: "handshake" }, newId);
  assert.deepEqual(scene.figures.map((figure) => [figure.id, figure.characterId]), [["a", "kai"], ["b", "mina"]]);
  const preset = ULTIMATE_DUO_PRESETS.find((item) => item.id === "handshake");
  assert.deepEqual(scene.figures[1].position, preset.right.position);
  const solo = sceneWithComposition(DEFAULT_POSE, { duo: "hug" }, newId);
  assert.equal(solo.figures.length, 2);
  assert.equal(solo.figures[1].characterId, null);
  assert.equal(sceneWithComposition(DEFAULT_POSE, { preset: "nope" }, newId), null);
  assert.equal(sceneWithComposition(DEFAULT_POSE, {}, newId), null);
});
