/* eslint-disable @typescript-eslint/no-require-imports */
// QA-11: figure count, capture framing and shading directives in the pose prompt.
//   node --test scripts/test-prompt-directives.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request.startsWith("@/")) request = path.join(__dirname, "..", request.slice(2));
  return resolve.call(this, request, ...rest);
};
const { buildPrompt } = require("../lib/providers/prompt.ts");
const { describeFigureFraming } = require("../lib/providers/figure-layout.ts");
const { buildPromptFigures, characterIdsFromPose } = require("../lib/generation/figures.ts");
const { DEFAULT_POSE, parsePoseState, figureLayoutSchema } = require("../types/pose.ts");
const { PAINT_STYLE_IDS, PAINT_STYLES } = require("../lib/pose/paint-styles.ts");

// Normalized screen points; outside 0..1 is outside the output frame.
const FULL = { head: [0.5, 0.15], chest: [0.5, 0.3], hips: [0.5, 0.5], knees: [0.5, 0.7], feet: [0.5, 0.9] };
const WAIST_UP = { head: [0.5, 0.2], chest: [0.5, 0.5], hips: [0.5, 0.85], knees: [0.5, 1.3], feet: [0.5, 1.8] };
const one = [{ name: "A", meta: {} }];
const posed = (style) => parsePoseState({ ...DEFAULT_POSE, style, renderMode: PAINT_STYLES[style].tone === "line" ? "sketch" : "color" });

test("framing: the shot follows which body points are inside the frame", () => {
  assert.equal(describeFigureFraming(undefined), null);
  assert.equal(describeFigureFraming({}), null);
  assert.equal(describeFigureFraming(FULL).shot, "FULL BODY");
  assert.equal(describeFigureFraming(WAIST_UP).shot, "WAIST-UP");
  assert.deepEqual(describeFigureFraming(WAIST_UP).outside, ["knees", "feet"]);
  assert.deepEqual(describeFigureFraming(WAIST_UP).edges, ["bottom"]);
  assert.equal(describeFigureFraming({ ...FULL, feet: [0.5, 1.2] }).shot, "KNEES-UP");
  assert.equal(describeFigureFraming({ ...WAIST_UP, hips: [0.5, 1.1] }).shot, "CHEST-UP");
  assert.equal(describeFigureFraming({ head: [0.5, 0.5], chest: [0.5, 1.2] }).shot, "HEAD-ONLY");
  // Without the feet we cannot tell full body from knees-up.
  assert.equal(describeFigureFraming({ head: [0.5, 0.2], knees: [0.5, 0.8] }).shot, null);
  // A figure lying across the frame has no head-to-feet shot, but its edges are still named.
  const lying = describeFigureFraming({ head: [-0.1, 0.5], hips: [0.4, 0.55], feet: [0.9, 0.6] });
  assert.equal(lying.shot, null);
  assert.deepEqual(lying.edges, ["left"]);
  assert.equal(describeFigureFraming(FULL).heightPercent, 80);
});

test("framing: half-body and full-body captures produce different prompts; old requests keep the old one", () => {
  const style = posed("color_cel");
  const full = buildPrompt(one, [{ characterIndex: 0, descriptor: "in the CENTER", landmarks: FULL }], style);
  const half = buildPrompt(one, [{ characterIndex: 0, descriptor: "in the CENTER", landmarks: WAIST_UP }], style);
  const old = buildPrompt(one, [{ characterIndex: 0, descriptor: "in the CENTER" }], style);
  assert.notEqual(full, half);
  assert.match(half, /FRAMING — keep the camera distance and crop of \[IMAGE 2\] exactly/);
  assert.match(half, /WAIST-UP — inside the frame: head, chest and hips; outside the frame: knees and feet/);
  assert.match(half, /do NOT zoom out, do NOT extend a cropped figure to full body, and do NOT draw body parts that are outside the frame/);
  assert.doesNotMatch(half, /Keep every full-body figure whole/);
  assert.match(full, /FULL BODY/);
  assert.match(full, /do not cut off its head or feet, and do not zoom in/);
  assert.doesNotMatch(full, /do NOT extend a cropped figure/);
  assert.doesNotMatch(old, /FRAMING/);
});

test("one character on two figures is described as two figures that share one reference", () => {
  const style = posed("color_cel");
  const p = buildPrompt(one, [
    { characterIndex: 0, descriptor: "on the LEFT", landmarks: WAIST_UP },
    { characterIndex: 0, descriptor: "on the RIGHT", landmarks: FULL },
  ], style, undefined, true);
  assert.match(p, /\[IMAGE 2\] is a POSE REFERENCE — plain light-gray 3D mannequins showing 2 figures/);
  assert.match(p, /- the mannequin on the LEFT is "A" — draw it as \[IMAGE 1\]/);
  assert.match(p, /- the mannequin on the RIGHT is "A" — draw it as \[IMAGE 1\]/);
  assert.match(p, /"A" plays 2 figures in this scene/);
  assert.match(p, /Draw exactly 2 figures/);
  assert.match(p, /showing all 2 figures together/);
  assert.doesNotMatch(p, /the character in the new pose/);
  // Reference numbering still counts unique characters: one reference, pose is [IMAGE 2], style [IMAGE 3].
  assert.match(p, /\[IMAGE 3\] is a STYLE REFERENCE/);
  assert.doesNotMatch(p, /\[IMAGE 4\]/);
  // Each figure gets its own framing line.
  assert.match(p, /the mannequin on the LEFT \("A"\): WAIST-UP/);
  assert.match(p, /the mannequin on the RIGHT \("A"\): FULL BODY/);
});

test("buildPromptFigures carries measured landmarks and maps a repeated character to one reference", () => {
  const pose = parsePoseState({
    ...DEFAULT_POSE,
    figures: [
      { ...DEFAULT_POSE.figures[0], id: "f1", characterId: "c1", position: [-1, 0, 0] },
      { ...DEFAULT_POSE.figures[0], id: "f2", characterId: "c1", position: [1, 0, 0] },
    ],
  });
  const ids = characterIdsFromPose(pose);
  assert.deepEqual(ids, ["c1"]);
  const layout = [
    figureLayoutSchema.parse({ figureId: "f1", x: 0.3, y: 0.5, depth: 4, landmarks: WAIST_UP }),
    figureLayoutSchema.parse({ figureId: "f2", x: 0.7, y: 0.5, depth: 4 }),
  ];
  const figs = buildPromptFigures(pose, ids, layout);
  assert.equal(figs.length, 2);
  assert.deepEqual(figs.map((f) => f.characterIndex), [0, 0]);
  assert.deepEqual(figs[0].landmarks, WAIST_UP);
  assert.equal(figs[1].landmarks, undefined);
  // Without a capture layout (old rows) there are no landmarks, so no framing lines.
  assert.ok(buildPromptFigures(pose, ids, null).every((f) => f.landmarks === undefined));
});

test("no style asks for shading its own direction forbids", () => {
  const cast = [[{ characterIndex: 0, descriptor: "in the CENTER" }], [{ characterIndex: 0, descriptor: "on the LEFT" }, { characterIndex: 0, descriptor: "on the RIGHT" }]];
  for (const id of PAINT_STYLE_IDS) {
    const s = PAINT_STYLES[id];
    const dir = s.direction ?? "";
    for (const figures of cast) {
      const tinted = { ...posed(id), light2d: { ...DEFAULT_POSE.light2d, color: "#ffaa66" } };
      const p = buildPrompt(one, figures, tinted, undefined, Boolean(s.reference));
      if (/no shading/.test(dir)) assert.doesNotMatch(p, /Cast shadows accordingly|light\/shadow shading/, id);
      if (/minimal.*shading/.test(dir)) assert.doesNotMatch(p, /light\/shadow shading/, id);
      if (/own art style exactly/.test(dir)) assert.doesNotMatch(p, /light\/shadow shading/, id);
      if (s.tone === "mono") assert.doesNotMatch(p, /light color/, id);
    }
  }
  const flat = buildPrompt(one, [{ characterIndex: 0, descriptor: "in the CENTER" }], posed("color_flat"));
  assert.match(flat, /Lighting: .* from the top-left of the frame/);
  assert.match(flat, /flat, uniform interior colors — no shading/);
  // Styles that do shade keep the old wording.
  assert.match(buildPrompt(one, [{ characterIndex: 0, descriptor: "in the CENTER" }], posed("color_cel")), /Cast shadows accordingly[\s\S]*light\/shadow shading/);
});

test("extra text is placed under a priority rule that protects pose, framing and mapping", () => {
  const style = posed("color_cel");
  const figs = [{ characterIndex: 0, descriptor: "in the CENTER" }];
  const p = buildPrompt(one, figs, style, "make it full body on a beach");
  assert.match(p, /PRIORITY: the pose, framing and figure-to-character mapping above are fixed[\s\S]*\nAdditional direction: make it full body on a beach$/);
  assert.doesNotMatch(buildPrompt(one, figs, style), /PRIORITY/);
});
