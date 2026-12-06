/* eslint-disable @typescript-eslint/no-require-imports */
// QA-01: the generation request carries the capture's live camera, landmark
// helpers, and an output size with the workshop frame's aspect ratio.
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

const { generationPose, validCaptureCamera, midpoint, lowerPoint } = require("../lib/pose/capture-snapshot.ts");
const { DEFAULT_POSE, CANVAS_SIZES, parsePoseState, figureLayoutSchema } = require("../types/pose.ts");
const { pickPoseOpenAISize, pickOpenAISize, backgroundParams } = require("../lib/providers/openai.ts");
const { IMAGE_MODEL_DEFAULT } = require("../lib/providers/models.ts");
const { z } = require("zod");

const live = { position: [1.25, 0.8, 2.1], target: [0.1, 0.95, -0.2], fov: 45 };

test("request pose carries the camera read with the capture, not the stale scene camera", () => {
  const stale = DEFAULT_POSE.camera;
  const sent = generationPose(DEFAULT_POSE, live);
  assert.deepEqual(sent.camera, live);
  assert.notDeepEqual(sent.camera, stale);
  // Body is JSON: the server parses what the worker later reads from generations.pose.
  const stored = parsePoseState(JSON.parse(JSON.stringify(sent)));
  assert.deepEqual(stored.camera, live);
  assert.deepEqual(stored.figures, DEFAULT_POSE.figures);
  // The scene itself is not changed.
  assert.deepEqual(DEFAULT_POSE.camera, stale);
});

test("without a usable capture camera the scene camera stays and the scene still parses", () => {
  for (const bad of [null, undefined, { ...live, fov: 5 }, { ...live, fov: 130 }, { ...live, position: [0, NaN, 1] }, { ...live, target: [0, 1] }]) {
    const sent = generationPose(DEFAULT_POSE, bad);
    assert.deepEqual(sent.camera, DEFAULT_POSE.camera);
    assert.equal(validCaptureCamera(bad), null);
    const stored = parsePoseState(JSON.parse(JSON.stringify(sent)));
    assert.equal(stored.figures[0].id, DEFAULT_POSE.figures[0].id);
  }
});

test("mannequin color flag follows the figure count, as before", () => {
  assert.equal(generationPose(DEFAULT_POSE, live).mannequinColors, false);
  const two = { ...DEFAULT_POSE, figures: [DEFAULT_POSE.figures[0], { ...DEFAULT_POSE.figures[0], id: "f2" }] };
  assert.equal(generationPose(two, live).mannequinColors, true);
});

test("landmark helpers: knees take the midpoint, feet the ankle lower on screen", () => {
  assert.deepEqual(midpoint([0.2, 0.6], [0.4, 0.8]), [0.30000000000000004, 0.7]);
  assert.deepEqual(midpoint(null, [0.4, 0.8]), [0.4, 0.8]);
  assert.equal(midpoint(null, null), null);
  assert.deepEqual(lowerPoint([0.3, 0.95], [0.5, 1.1]), [0.5, 1.1]);
  assert.deepEqual(lowerPoint([0.3, 0.95], null), [0.3, 0.95]);
});

test("layout landmarks survive the server's layout schema (route and worker)", () => {
  const layout = [{ figureId: "f1", x: 0.5, y: 0.5, depth: 3, landmarks: { head: [0.5, 0.1], hips: [0.5, 0.55], feet: [0.48, 1.2] } }];
  const parsed = z.array(figureLayoutSchema).parse(JSON.parse(JSON.stringify(layout)));
  assert.deepEqual(parsed, layout);
  // Legacy figures and old rows have no landmarks.
  assert.deepEqual(z.array(figureLayoutSchema).parse([{ figureId: "f1", x: 0.5, y: 0.5, depth: 3 }]), [{ figureId: "f1", x: 0.5, y: 0.5, depth: 3 }]);
});

const ratio = (size) => { const [w, h] = size.split("x").map(Number); return w / h; };

test("gpt-image-2 pose output has each workshop frame's exact aspect ratio", () => {
  const expected = { "1:1": "1024x1024", "3:4": "864x1152", "4:3": "1152x864", "9:16": "864x1536", "16:9": "1536x864" };
  for (const [aspect, dims] of Object.entries(CANVAS_SIZES)) {
    const size = pickPoseOpenAISize(dims, "gpt-image-2");
    assert.equal(size, expected[aspect]);
    assert.ok(Math.abs(ratio(size) / (dims.w / dims.h) - 1) < 1e-12, aspect);
  }
  // Roadmap sizes for true 9:16 / 16:9 are also valid requests.
  assert.equal(pickPoseOpenAISize({ w: 864, h: 1536 }, "gpt-image-2"), "864x1536");
  assert.equal(pickPoseOpenAISize({ w: 1536, h: 864 }, "gpt-image-2-2026-04-21"), "1536x864");
});

test("the default image model is sunburst and keeps the exact workshop size", () => {
  assert.equal(IMAGE_MODEL_DEFAULT, "gpt-image-2.6-sunburst");
  assert.equal(pickPoseOpenAISize({ w: 864, h: 1152 }, "gpt-image-2.6-sunburst"), "864x1152");
  assert.equal(pickPoseOpenAISize({ w: 864, h: 1536 }, IMAGE_MODEL_DEFAULT), "864x1536");
});

test("workshop background maps to an explicit API background; transparent needs png", () => {
  const m = "gpt-image-2.6-sunburst";
  assert.deepEqual(backgroundParams("transparent", m), { background: "transparent", output_format: "png" });
  assert.deepEqual(backgroundParams("white", m), { background: "opaque" });
  assert.deepEqual(backgroundParams("auto", m), { background: "opaque" });
  assert.deepEqual(backgroundParams(undefined, m), { background: "opaque" }); // old scenes
  assert.deepEqual(backgroundParams("transparent", "gpt-image-2"), { background: "transparent", output_format: "png" });
  assert.deepEqual(backgroundParams("transparent", "gpt-image-1"), {});
  assert.equal(parsePoseState({ ...DEFAULT_POSE, background: "transparent" }).background, "transparent");
  assert.equal(parsePoseState({ ...DEFAULT_POSE, background: "white" }).background, "white");
});

test("sizes outside gpt-image-2's limits, or other models, keep the standard sizes", () => {
  assert.equal(pickPoseOpenAISize({ w: 864, h: 1152 }, "gpt-image-1"), "1024x1536");
  assert.equal(pickPoseOpenAISize({ w: 870, h: 1152 }, "gpt-image-2"), "1024x1536"); // not a multiple of 16
  assert.equal(pickPoseOpenAISize({ w: 512, h: 512 }, "gpt-image-2"), "1024x1024"); // too few pixels
  assert.equal(pickPoseOpenAISize({ w: 3200, h: 1024 }, "gpt-image-2"), "1536x1024"); // wider than 3:1
  assert.equal(pickPoseOpenAISize({ w: 4096, h: 2304 }, "gpt-image-2"), "1536x1024"); // edge over 3840
  // Concept art keeps the old mapping.
  assert.equal(pickOpenAISize(CANVAS_SIZES["3:4"]), "1024x1536");
});

test("aspect error of the old standard mapping against each workshop frame (QA-01 measurement)", () => {
  const rows = Object.entries(CANVAS_SIZES).map(([aspect, dims]) => {
    const frame = dims.w / dims.h;
    const err = (size) => Math.round((ratio(size) / frame - 1) * 1000) / 10;
    return { aspect, frame: Math.round(frame * 10000) / 10000, before: err(pickOpenAISize(dims)), after: err(pickPoseOpenAISize(dims, "gpt-image-2")) };
  });
  if (process.env.QA01_PRINT) console.table(rows);
  assert.deepEqual(rows.map((r) => r.before), [0, -11.1, 12.5, 18.5, -15.6]);
  assert.deepEqual(rows.map((r) => r.after), [0, 0, 0, 0, 0]);
});
