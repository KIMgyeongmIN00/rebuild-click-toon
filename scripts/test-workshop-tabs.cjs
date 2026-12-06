/* eslint-disable @typescript-eslint/no-require-imports */
// Workroom tabs: styles in the prompt, saved poses, silhouettes.
//   node --test scripts/test-workshop-tabs.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
// Resolve the "@/..." alias for modules that use it.
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request.startsWith("@/")) request = path.join(__dirname, "..", request.slice(2));
  return resolve.call(this, request, ...rest);
};
const { buildPrompt } = require("../lib/providers/prompt.ts");
const { DEFAULT_POSE, parsePoseState, poseStateSchema } = require("../types/pose.ts");
const { savedSceneSchema, parseTags } = require("../lib/pose/saved-scenes.ts");
const { poseSilhouette, poseTopHeight, silhouetteViewBox } = require("../lib/pose/pose-silhouette.ts");
const { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } = require("../lib/pose/ultimate-rig-presets.ts");

const character = [{ name: "카일", meta: {} }];
const figures = [{ characterIndex: 0, descriptor: "in the center" }];
const prompt = (pose) => buildPrompt(character, figures, pose);

test("a style adds an art-direction line; scenes without a style keep the old prompt", () => {
  const legacy = parsePoseState({ ...DEFAULT_POSE, style: undefined, background: undefined });
  assert.equal(legacy.style, undefined);
  assert.doesNotMatch(prompt(legacy), /BACKGROUND:/);
  assert.doesNotMatch(prompt(legacy), /ART STYLE/);
  assert.match(prompt({ ...legacy, style: "watercolor" }), /ART STYLE: watercolor illustration/);
  // The character's own style is asked for explicitly, and it is the default for new scenes.
  assert.match(prompt({ ...legacy, style: "reference" }), /ART STYLE: keep the character reference image's own art style exactly/);
  assert.equal(DEFAULT_POSE.style, "color_basic");
  assert.match(prompt({ ...legacy, style: "color_basic" }), /ART STYLE: keep the character reference image's own art style exactly/);
  const mono = prompt({ ...legacy, style: "mono_tone" });
  assert.match(mono, /shaded with grayscale screentone/);
  assert.doesNotMatch(mono, /fully colored/);
  // Line sketch is the sketch render mode, with no extra style line.
  const sketch = prompt({ ...legacy, style: "line_sketch", renderMode: "sketch" });
  assert.match(sketch, /LINE ART only/);
  assert.doesNotMatch(sketch, /ART STYLE/);
  assert.equal(poseStateSchema.safeParse({ ...DEFAULT_POSE, style: "oil_painting" }).success, false);
  // The pose comes from the mannequin only; character sheets (often T-poses) must not lend theirs.
  assert.match(prompt(legacy), /Ignore its pose, arm and leg positions/);
  assert.match(prompt(legacy), /pose comes ONLY from this image/);
});

test("image-style-request: tones, the style reference image and the background switch", () => {
  const base = parsePoseState(DEFAULT_POSE);
  // A sample-backed style is sent as the last image and only its rendering is borrowed.
  const cel = buildPrompt(character, figures, { ...base, style: "color_cel" }, undefined, true);
  assert.match(cel, /\[IMAGE 3\] is a STYLE REFERENCE/);
  assert.match(cel, /do NOT copy that person's face, hair/);
  assert.match(cel, /ART STYLE: anime cel shading/);
  assert.match(cel, /only the drawing style changes/);
  assert.doesNotMatch(buildPrompt(character, figures, { ...base, style: "color_cel" }), /STYLE REFERENCE/);
  // The character's own coloring is not restyled.
  assert.match(prompt(base), /Do not redesign, restyle, age, or alter the character/);
  // Black and white: no color anywhere, light still applies.
  const noir = buildPrompt(character, figures, { ...base, style: "mono_noir" }, undefined, true);
  assert.match(noir, /No color at all/);
  assert.match(noir, /Lighting:/);
  // Line art: no light, and the background switch decides between a scene and plain white.
  const lineAuto = prompt({ ...base, style: "line_bold", renderMode: "sketch" });
  assert.match(lineAuto, /LINE ART only/);
  assert.doesNotMatch(lineAuto, /Lighting:/);
  assert.match(lineAuto, /BACKGROUND: draw a background scene .* in the same line-art style/);
  assert.doesNotMatch(lineAuto, /on a plain white background/);
  const lineWhite = prompt({ ...base, style: "line_bold", renderMode: "sketch", background: "white" });
  assert.match(lineWhite, /#FFFFFF/);
  assert.match(lineWhite, /on a plain white background/);
  assert.match(prompt({ ...base, background: "white" }), /BACKGROUND: a plain, pure white \(#FFFFFF\) background only/);
  // Transparent: no scenery, no ground shadow, characters stay opaque; line art says so too.
  assert.match(prompt({ ...base, background: "transparent" }), /BACKGROUND: the background must be fully transparent .*no ground shadow.*fully opaque/);
  const lineClear = prompt({ ...base, style: "line_bold", renderMode: "sketch", background: "transparent" });
  assert.match(lineClear, /on a transparent background/);
  assert.doesNotMatch(lineClear, /plain white background/);
  // Every offered style resolves, and the first-generation ones map to a successor.
  const { STYLE_IDS, PAINT_STYLES, currentStyleOf, renderModeForStyle } = require("../lib/pose/paint-styles.ts");
  for (const id of STYLE_IDS) assert.equal(renderModeForStyle(id), PAINT_STYLES[id].tone === "line" ? "sketch" : "color");
  assert.equal(currentStyleOf("modern_webtoon"), "color_webtoon");
  assert.equal(currentStyleOf("line_sketch"), "line_basic");
  assert.equal(currentStyleOf(undefined, "sketch"), "line_basic");
  assert.equal(currentStyleOf("reference"), "color_basic");
});

test("a color-coded render names each mannequin by color and keeps the tint off the characters", () => {
  const two = [{ name: "세라", meta: {} }, { name: "빛나리", meta: {} }];
  const legacy = parsePoseState({ ...DEFAULT_POSE, style: undefined, background: undefined });
  const colored = buildPrompt(two, [{ characterIndex: 0, descriptor: "in the CENTER, nearer to the camera", color: "BLUE" }, { characterIndex: 1, descriptor: "in the CENTER, farther from the camera", color: "TEAL (green-blue)" }], legacy);
  assert.match(colored, /the BLUE mannequin in the CENTER, nearer to the camera is "세라"/);
  assert.match(colored, /Never use these tint colors for the characters' clothes/);
  // Renders made before colors keep the old mapping sentence.
  const plain = buildPrompt(two, [{ characterIndex: 0, descriptor: "on the LEFT" }, { characterIndex: 1, descriptor: "on the RIGHT" }], legacy);
  assert.match(plain, /- the mannequin on the LEFT is "세라"/);
  assert.doesNotMatch(plain, /tint colors/);
});

test("saved poses validate per scope and tags are cleaned", () => {
  const base = { id: "a", name: "기본", tags: [], createdAt: 1 };
  // "Camera angle only" saves the canvas view and its field of view (W15).
  assert.ok(savedSceneSchema.safeParse({ ...base, scope: "camera", camera: { position: [0, 1, 4], target: [0, 1, 0], fov: 38 } }).success);
  assert.equal(savedSceneSchema.safeParse({ ...base, scope: "camera" }).success, false);
  assert.ok(savedSceneSchema.safeParse({ ...base, scope: "figure", pose: DEFAULT_POSE.figures[0].ultimateRigPose }).success);
  assert.ok(savedSceneSchema.safeParse({ ...base, scope: "scene", figures: DEFAULT_POSE.figures }).success);
  assert.equal(savedSceneSchema.safeParse({ ...base, scope: "scene", figures: [] }).success, false);
  assert.deepEqual(parseTags("액션, 2인 #전투  액션"), ["액션", "2인", "전투"]);
});

test("silhouettes follow the pose: raised arms go above the head, a squat is shorter", () => {
  const preset = (id) => ultimatePoseForPreset(ULTIMATE_RIG_PRESETS.find((item) => item.id === id));
  const [cheer] = poseSilhouette([{ pose: preset("cheer") }]);
  const handY = Math.min(...cheer.lines.map(([, y1, , y2]) => Math.min(y1, y2)));
  assert.ok(handY < cheer.head.y - cheer.head.r, "hands above the head");
  const height = (sil) => Math.max(...sil.lines.flatMap(([, y1, , y2]) => [y1, y2])) - (sil.head.y - sil.head.r);
  const [stand] = poseSilhouette([{ pose: preset("base") }]);
  const [squat] = poseSilhouette([{ pose: preset("squat") }]);
  assert.ok(height(squat) < height(stand) * 0.8);
  assert.match(silhouetteViewBox([stand]), /^-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+$/);
  // Head-height badges: about the rig's 1.7 standing, clearly lower crouched.
  const standing = poseTopHeight(preset("base"));
  assert.ok(standing > 1.5 && standing < 1.9, String(standing));
  assert.ok(poseTopHeight(preset("squat")) < standing * 0.8);
});
