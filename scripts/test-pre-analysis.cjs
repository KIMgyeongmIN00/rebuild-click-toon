/* eslint-disable @typescript-eslint/no-require-imports */
// QA-02: pre-generation scene analysis — rig facing, contract checks, fallback and prompt merge.
//   node --test scripts/test-pre-analysis.cjs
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
const { figureGeometry, cameraAngle, facingFromYaw, facingConflicts } = require("../lib/generation/scene-facing.ts");
const { runPreAnalysis, validateSceneAnalysis, analysisPromptText, preAnalysisEnabled, preAnalysisMode, preAnalysisModel, computeSceneFacing } = require("../lib/generation/pre-analysis.ts");
const { buildPromptFigures, characterIdsFromPose } = require("../lib/generation/figures.ts");
const { DEFAULT_POSE, parsePoseState } = require("../types/pose.ts");
const { PAINT_STYLE_IDS, PAINT_STYLES } = require("../lib/pose/paint-styles.ts");
const { createUltimateRigPose } = require("../lib/pose/ultimate-rig.ts");

const FULL = { head: [0.5, 0.15], chest: [0.5, 0.3], hips: [0.5, 0.5], knees: [0.5, 0.7], feet: [0.5, 0.9] };
const rig = (joints = {}) => ({ ...createUltimateRigPose(), joints });
const figure = (over = {}) => ({ ...DEFAULT_POSE.figures[0], characterId: "c1", ultimateRigPose: rig(), ...over });
const scene = (figures, over = {}) => parsePoseState({ ...DEFAULT_POSE, figures, style: "color_cel", background: "white", ...over });

function input(pose, layout = null) {
  const ids = characterIdsFromPose(pose);
  return {
    pose,
    figures: buildPromptFigures(pose, ids, layout),
    characterNames: ids.map((id) => `name-${id}`),
    poseRenderImage: { buffer: Buffer.from("png"), mime: "image/png" },
  };
}

const rawFigure = (n, over = {}) => ({
  figure: n, bodyFacing: "front", headFacing: "front", headNote: "", visibleLimbs: ["both arms"], hiddenLimbs: [],
  screenPosition: "center", gaze: "toward the viewer", ...over,
});
const raw = (figures, over = {}) => ({
  version: 1,
  figures,
  relations: [],
  composition: { shot: "full_body", cameraAngle: "eye_level", notes: "" },
  color: { tone: "bright daylight", palette: ["navy", "beige"], light: "sun from the upper left" },
  sketch: { lineWeight: "medium", linework: "clean confident lines" },
  background: "a quiet street",
  avoid: ["drawing the mannequin grid"],
  uncertain: [],
  ...over,
});
const stub = (answer) => async () => ({ outputText: typeof answer === "string" ? answer : JSON.stringify(answer), usage: { inputTokens: 10, outputTokens: 5, reasoningTokens: 0, totalTokens: 15 }, requestId: "req" });

test("rig facing: turn and joints decide front, side and back as the camera sees them", () => {
  const cam = DEFAULT_POSE.camera;
  assert.equal(figureGeometry(figure(), cam).body.facing, "front");
  assert.equal(figureGeometry(figure({ rotationY: Math.PI }), cam).body.facing, "back");
  // +90° turns the chest to world +X, which is the image's right for the default camera.
  assert.equal(figureGeometry(figure({ rotationY: Math.PI / 2 }), cam).body.facing, "profile_to_image_right");
  assert.equal(figureGeometry(figure({ rotationY: -Math.PI / 2 }), cam).body.facing, "profile_to_image_left");
  // Back to the camera, head turned 100° on the neck: looking over the shoulder.
  const over = figureGeometry(figure({ rotationY: Math.PI, ultimateRigPose: rig({ head: [0, (100 * Math.PI) / 180, 0] }) }), cam);
  assert.equal(over.body.facing, "back");
  assert.match(over.head.facing, /^profile_to_image_/);
  // Without rig joints the turn alone is a hint.
  assert.equal(figureGeometry({ ...figure({ rotationY: Math.PI }), ultimateRigPose: undefined }, cam).body.source, "yaw-only");
  // The same figure seen by a camera standing behind it faces front.
  assert.equal(figureGeometry(figure({ rotationY: Math.PI }), { position: [0, 1.4, -4], target: [0, 1, 0], fov: 50 }).body.facing, "front");
  assert.equal(facingFromYaw(45), "front_3q_to_image_right");
  assert.equal(facingFromYaw(-130), "back_3q_to_image_left");
  assert.ok(facingConflicts("back", "front_3q_to_image_left"));
  assert.ok(!facingConflicts("back", "profile_to_image_left"));
});

test("camera angle: high, eye level and low from the snapshot", () => {
  assert.equal(cameraAngle(DEFAULT_POSE.camera).angle, "eye_level");
  assert.equal(cameraAngle({ position: [0, 0.3, 2], target: [0, 1.5, 0], fov: 50 }).angle, "low");
  assert.equal(cameraAngle({ position: [0, 4, 2], target: [0, 1, 0], fov: 50 }).angle, "high");
});

test("flag: off unless PRE_ANALYSIS_ENABLED is exactly true; model falls back to the photo pose model", async () => {
  assert.equal(preAnalysisEnabled({}), false);
  assert.equal(preAnalysisEnabled({ PRE_ANALYSIS_ENABLED: "1" }), false);
  assert.equal(preAnalysisEnabled({ PRE_ANALYSIS_ENABLED: "true" }), true);
  assert.equal(preAnalysisModel({ OPENAI_POSE_MODEL: "pose-m" }), "pose-m");
  assert.equal(preAnalysisModel({ OPENAI_POSE_MODEL: "pose-m", OPENAI_ANALYSIS_MODEL: "an-m" }), "an-m");
  let called = false;
  const r = await runPreAnalysis(input(scene([figure()])), { enabled: false, call: async () => { called = true; throw new Error("x"); } });
  assert.equal(called, false);
  assert.equal(r.analysis, null);
  assert.equal(r.record.outcome, "disabled");
});

test("the analysis request carries the fixed scene data and the rig facing hint", () => {
  const text = analysisPromptText({ ...input(scene([figure({ rotationY: Math.PI })])), extraPrompt: "rainy day" });
  assert.match(text, /"figureCount":1/);
  assert.match(text, /"body":"back"/);
  assert.match(text, /computed from rig joints/);
  assert.match(text, /"shading":"full"/);
  assert.match(text, /rainy day/);
});

test("valid JSON is merged after the fixed directives and before the user's direction", async () => {
  const pose = scene([figure({ rotationY: Math.PI })], { background: "auto" });
  const inp = { ...input(pose), extraPrompt: "smile" };
  const r = await runPreAnalysis(inp, { enabled: true, call: stub(raw([rawFigure(1, { bodyFacing: "back", headFacing: "back" })])) });
  assert.equal(r.record.outcome, "ok");
  assert.equal(r.record.usage.totalTokens, 15);
  const p = buildPrompt([{ name: "A", meta: {} }], inp.figures, pose, "smile", false, r.analysis);
  assert.match(p, /Compose for a 3:4 frame\.\nSCENE ANALYSIS \(v1\)/);
  assert.match(p, /SCENE ANALYSIS[\s\S]*\nPRIORITY:[\s\S]*Additional direction: smile$/);
  assert.match(p, /- the character: body seen from BEHIND \(back view\); draw the back of the shoulders and outfit; .*draw the back of the head; the face is NOT visible/);
  assert.match(p, /Background idea: a quiet street\./);
  // Without an analysis the prompt is exactly the old one.
  assert.equal(buildPrompt([{ name: "A", meta: {} }], inp.figures, pose, "smile", false, null), buildPrompt([{ name: "A", meta: {} }], inp.figures, pose, "smile", false));
});

test("invalid JSON, wrong figure mapping, API errors and timeouts fall back to no analysis", async () => {
  const inp = input(scene([figure(), figure({ id: "f2", characterId: "c2", position: [1, 0, 0] })]));
  const cases = [
    ["not json", stub("{oops"), "invalid", /not JSON/],
    ["missing figure", stub(raw([rawFigure(1)])), "invalid", /figure mapping/],
    ["duplicate figure", stub(raw([rawFigure(1), rawFigure(1)])), "invalid", /figure mapping/],
    ["extra figure", stub(raw([rawFigure(1), rawFigure(2), rawFigure(3)])), "invalid", /figure mapping/],
    ["extra key", stub({ ...raw([rawFigure(1), rawFigure(2)]), characters: ["x"] }), "invalid", /schema/],
    ["wrong version", stub({ ...raw([rawFigure(1), rawFigure(2)]), version: 2 }), "invalid", /schema/],
    ["bad enum", stub(raw([rawFigure(1, { bodyFacing: "upside" }), rawFigure(2)])), "invalid", /schema/],
    ["api error", async () => { throw new Error("500 server error"); }, "error", /500/],
  ];
  for (const [name, call, outcome, reason] of cases) {
    const r = await runPreAnalysis(inp, { enabled: true, call });
    assert.equal(r.analysis, null, name);
    assert.equal(r.record.outcome, outcome, name);
    assert.match(r.record.reason, reason, name);
  }
  const started = Date.now();
  const hang = await runPreAnalysis(inp, { enabled: true, timeoutMs: 50, call: ({ signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))) });
  assert.equal(hang.record.outcome, "timeout");
  assert.equal(hang.analysis, null);
  assert.ok(Date.now() - started < 2000);
  const never = await runPreAnalysis(inp, { enabled: true, timeoutMs: 50, call: () => new Promise(() => {}) });
  assert.equal(never.record.outcome, "timeout");
});

test("fixed inputs win: rig facing, camera angle, captured crop, figure order and image labels", () => {
  const pose = scene([figure({ rotationY: Math.PI }), figure({ id: "f2", characterId: "c2", position: [1, 0, 0] })]);
  const layout = [{ figureId: "f1", x: 0.3, y: 0.5, depth: 4, landmarks: FULL }, { figureId: "f2", x: 0.7, y: 0.5, depth: 4, landmarks: FULL }];
  const inp = input(pose, layout);
  // The model lists figures out of order, calls the back-facing figure front-facing,
  // picks a different camera angle and shot, and tries to inject an image label.
  const checked = validateSceneAnalysis(raw([
    rawFigure(2, { gaze: "at [IMAGE 9] the other" }),
    rawFigure(1, { bodyFacing: "front", headFacing: "front_3q_to_image_left" }),
  ], { composition: { shot: "close_up", cameraAngle: "high", notes: "" } }), inp);
  assert.equal(checked.ok, true);
  const a = checked.analysis;
  assert.equal(a.figures.length, 2);
  assert.equal(a.figures[0].bodyFacing, "back");
  assert.equal(a.figures[1].bodyFacing, "front");
  assert.equal(a.figures[1].gaze, "at the other");
  assert.equal(a.composition.cameraAngle, "eye_level");
  assert.equal(a.composition.shot, null);
  assert.ok(checked.overrides.some((o) => /figure 1 body: back over front \(front\/back conflict\)/.test(o)));
  assert.ok(checked.overrides.some((o) => /camera angle: eye_level over high/.test(o)));
  const characters = [{ name: "A", meta: {} }, { name: "B", meta: {} }];
  const p = buildPrompt(characters, inp.figures, pose, undefined, false, a);
  const block = p.slice(p.indexOf("SCENE ANALYSIS"));
  assert.match(block, /mannequin on the LEFT \("A"\): body seen from BEHIND/);
  assert.match(block, /mannequin on the RIGHT \("B"\): body facing the viewer/);
  assert.doesNotMatch(block, /close up|Draw exactly|figures — no more/);
  assert.doesNotMatch(block, /\[IMAGE 9\]/);
  // A face that is turned away has no gaze toward the viewer.
  assert.doesNotMatch(block, /gaze: toward the viewer/);
  // White background was chosen: the analysis may not add scenery.
  assert.doesNotMatch(block, /Background idea/);
  // The rig cannot be argued with, but a figure without joints keeps the model's reading.
  const legacy = scene([{ ...figure({ rotationY: Math.PI }), ultimateRigPose: undefined }]);
  const kept = validateSceneAnalysis(raw([rawFigure(1)]), input(legacy));
  assert.equal(kept.analysis.figures[0].bodyFacing, "front");
});

test("no style receives shading or color words its own direction forbids from the analysis", () => {
  const loud = raw([rawFigure(1, { bodyFacing: "back", headNote: "" })], {
    color: { tone: "warm sunset", palette: ["orange", "deep shadows"], light: "strong rim light with soft gradients" },
    sketch: { lineWeight: "thin", linework: "soft shading and thin lines" },
    composition: { shot: "full_body", cameraAngle: "eye_level", notes: "dramatic cast shadow on the floor" },
    avoid: ["flat lighting", "losing the shadow under the chin"],
  });
  const SHADING = /shad|gradient|highlight|rim ?light/i;
  const COLOR = /colou?r|palette|orange|warm|sunset/i;
  for (const id of PAINT_STYLE_IDS) {
    const s = PAINT_STYLES[id];
    const pose = parsePoseState({ ...DEFAULT_POSE, figures: [figure()], style: id, renderMode: s.tone === "line" ? "sketch" : "color", background: "auto" });
    const inp = input(pose);
    const checked = validateSceneAnalysis(loud, inp);
    const p = buildPrompt([{ name: "A", meta: {} }], inp.figures, pose, undefined, false, checked.analysis);
    const block = p.slice(p.indexOf("SCENE ANALYSIS"));
    const dir = s.direction ?? "";
    if (/no shading|minimal.*shading|own art style exactly/.test(dir) || s.tone === "line") assert.doesNotMatch(block, SHADING, id);
    if (s.tone !== "color") assert.doesNotMatch(block.replace(/line weight/g, ""), COLOR, id);
    // QA-11's checks still hold with the analysis in the prompt.
    if (/no shading/.test(dir)) assert.doesNotMatch(p, /Cast shadows accordingly|light\/shadow shading/, id);
    // A style that already sets the line weight is not given another.
    if (/\b(bold|thick|thin|fine|heavy|delicate)\b|line weight/i.test(dir)) assert.doesNotMatch(block, /thin line weight/, id);
  }
});

test("mode: PRE_ANALYSIS_MODE off|facing|full wins; PRE_ANALYSIS_ENABLED=true still means full; default off", () => {
  assert.equal(preAnalysisMode({}), "off");
  assert.equal(preAnalysisMode({ PRE_ANALYSIS_ENABLED: "false" }), "off");
  assert.equal(preAnalysisMode({ PRE_ANALYSIS_ENABLED: "true" }), "full");
  assert.equal(preAnalysisMode({ PRE_ANALYSIS_MODE: "facing" }), "facing");
  assert.equal(preAnalysisMode({ PRE_ANALYSIS_MODE: " FULL " }), "full");
  assert.equal(preAnalysisMode({ PRE_ANALYSIS_MODE: "off", PRE_ANALYSIS_ENABLED: "true" }), "off");
  assert.equal(preAnalysisMode({ PRE_ANALYSIS_MODE: "facing", PRE_ANALYSIS_ENABLED: "true" }), "facing");
  // An unknown value falls back to the older flag.
  assert.equal(preAnalysisMode({ PRE_ANALYSIS_MODE: "yes" }), "off");
  assert.equal(preAnalysisMode({ PRE_ANALYSIS_MODE: "yes", PRE_ANALYSIS_ENABLED: "true" }), "full");
  assert.equal(preAnalysisEnabled({ PRE_ANALYSIS_MODE: "facing" }), false);
  assert.equal(preAnalysisEnabled({ PRE_ANALYSIS_MODE: "full" }), true);
});

const noCall = () => { throw new Error("the facing and off modes must not call the model"); };

test("mode off: no call and the prompt is byte-identical to a prompt built without any block", async () => {
  const pose = scene([figure({ rotationY: Math.PI })]);
  const inp = { ...input(pose), extraPrompt: "smile" };
  const r = await runPreAnalysis(inp, { mode: "off", call: noCall });
  assert.equal(r.analysis, null);
  assert.equal(r.facing, null);
  assert.equal(r.record.outcome, "disabled");
  assert.equal(r.record.facingBlock, false);
  const chars = [{ name: "A", meta: {} }];
  const today = buildPrompt(chars, inp.figures, pose, "smile", true);
  assert.equal(buildPrompt(chars, inp.figures, pose, "smile", true, r.analysis, r.facing), today);
  assert.doesNotMatch(today, /BODY DIRECTION|SCENE ANALYSIS/);
});

test("mode facing: no call; the prompt is the off prompt plus exactly the facing block after Compose", async () => {
  // Turned away, head turned 90° over the shoulder through the neck chain, seen from above.
  const deg = Math.PI / 180;
  const overShoulder = figure({ rotationY: Math.PI, ultimateRigPose: rig({ neck: [0, 30 * deg, 0], neck1: [0, 30 * deg, 0], head: [0, 30 * deg, 0] }) });
  const pose = scene([overShoulder], { camera: { position: [0, 4, 3], target: [0, 1, 0], fov: 50 } });
  const inp = { ...input(pose), extraPrompt: "smile" };
  const r = await runPreAnalysis(inp, { mode: "facing", call: noCall });
  assert.equal(r.analysis, null);
  assert.equal(r.record.outcome, "facing");
  assert.equal(r.record.facingBlock, true);
  assert.equal(r.record.durationMs, 0);
  assert.equal(r.facing.figures[0].bodyFacing, "back");
  assert.match(r.facing.figures[0].headFacing, /^profile_to_image_/);
  assert.equal(r.facing.cameraAngle, "high");
  const chars = [{ name: "A", meta: {} }];
  const off = buildPrompt(chars, inp.figures, pose, "smile", true);
  const withFacing = buildPrompt(chars, inp.figures, pose, "smile", true, null, r.facing);
  const side = r.facing.figures[0].headFacing.endsWith("left") ? "left" : "right";
  const block = [
    "BODY DIRECTION — computed exactly from the workshop's 3D rig and capture camera. Follow these body and head directions exactly; for everything else, [IMAGE 2] and the rules above win:",
    `- the character: body seen from BEHIND (back view); draw the back of the shoulders and outfit; the chest is turned away from the viewer; head in side profile, facing the ${side} side of the image; the head turns to look to the side over the shoulder.`,
    "Camera: high angle (camera looking down).",
  ].join("\n");
  assert.equal(withFacing, off.replace("Compose for a 3:4 frame.\n", `Compose for a 3:4 frame.\n${block}\n`));
  // The analysis, when present, replaces the facing block (it already carries the facing).
  const analysed = validateSceneAnalysis(raw([rawFigure(1)]), inp).analysis;
  const full = buildPrompt(chars, inp.figures, pose, "smile", true, analysed, r.facing);
  assert.doesNotMatch(full, /BODY DIRECTION/);
  assert.equal(full, buildPrompt(chars, inp.figures, pose, "smile", true, analysed));
});

test("mode facing: one line per figure; figures without rig joints get none", async () => {
  const pose = scene([figure(), figure({ id: "f2", characterId: "c2", position: [1, 0, 0], rotationY: Math.PI })]);
  const layout = [{ figureId: "f1", x: 0.3, y: 0.5, depth: 4, landmarks: FULL }, { figureId: "f2", x: 0.7, y: 0.5, depth: 4, landmarks: FULL }];
  const inp = input(pose, layout);
  const { facing } = await runPreAnalysis(inp, { mode: "facing", call: noCall });
  const p = buildPrompt([{ name: "A", meta: {} }, { name: "B", meta: {} }], inp.figures, pose, undefined, true, null, facing);
  const block = p.slice(p.indexOf("BODY DIRECTION")).split("\n");
  assert.equal(block.length, 4);
  assert.match(block[1], /^- the mannequin on the LEFT \("A"\): body facing the viewer \(front view\)\.$/);
  assert.match(block[2], /^- the mannequin on the RIGHT \("B"\): body seen from BEHIND \(back view\);.*the face is NOT visible\.$/);
  assert.equal(block[3], "Camera: eye-level camera.");
  // Old figures (turn only, no joints) are not stated as exact: no block at all.
  const legacy = scene([{ ...figure({ rotationY: Math.PI }), ultimateRigPose: undefined }]);
  assert.equal(computeSceneFacing(input(legacy)), null);
  const r = await runPreAnalysis(input(legacy), { mode: "facing", call: noCall });
  assert.equal(r.facing, null);
  assert.equal(r.record.facingBlock, false);
});

test("mode full: a failed analysis falls back to the facing block; a good one carries no separate block", async () => {
  const inp = input(scene([figure({ rotationY: Math.PI })]));
  const failed = await runPreAnalysis(inp, { mode: "full", call: stub("{oops") });
  assert.equal(failed.record.outcome, "invalid");
  assert.equal(failed.analysis, null);
  assert.equal(failed.record.facingBlock, true);
  assert.equal(failed.facing.figures[0].bodyFacing, "back");
  const ok = await runPreAnalysis(inp, { mode: "full", call: stub(raw([rawFigure(1)])) });
  assert.equal(ok.record.outcome, "ok");
  assert.equal(ok.record.mode, "full");
  assert.equal(ok.facing, null);
  assert.equal(ok.analysis.figures[0].bodyFacing, "back");
});
