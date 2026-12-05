/* eslint-disable @typescript-eslint/no-require-imports */
// QA-03: shared compositions open with their camera through the live camera's
// restore(), old results fall back to the default framing, and whole-scene
// saves carry an optional camera that older saves lack.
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

const { feedResultCamera, savedSceneCamera, cameraRestoreQueue } = require("../lib/pose/camera-restore.ts");
const { savedSceneSchema, savedPayload } = require("../lib/pose/saved-scenes.ts");
const { resultScene } = require("../lib/server/feed.ts");
const { DEFAULT_POSE } = require("../types/pose.ts");

const live = { position: [1.25, 0.8, 2.1], target: [0.1, 0.95, -0.2], fov: 35 };
const figure = DEFAULT_POSE.figures[0];
const base = { id: "x", name: "장면", createdAt: 0 };

test("a public result opens with its stored camera", () => {
  const { camera } = resultScene({ ...DEFAULT_POSE, camera: live });
  assert.deepEqual(feedResultCamera(camera), live);
});

test("a result without a camera, or with an invalid one, opens with the default framing", () => {
  assert.deepEqual(feedResultCamera(resultScene({ figures: [figure] }).camera), DEFAULT_POSE.camera);
  assert.deepEqual(feedResultCamera(null), DEFAULT_POSE.camera);
  assert.deepEqual(feedResultCamera({ position: [0, 1, NaN], target: [0, 1, 0], fov: 50 }), DEFAULT_POSE.camera);
  // Pre-QA-01 results stored the untouched default: that opens as the default.
  assert.deepEqual(feedResultCamera(resultScene(DEFAULT_POSE).camera), DEFAULT_POSE.camera);
  // The fallback is a copy, not the shared default object.
  assert.notEqual(feedResultCamera(null), DEFAULT_POSE.camera);
});

test("a public result never brings the author's characters", () => {
  const { figures } = resultScene({ ...DEFAULT_POSE, figures: [{ ...figure, characterId: "author-character" }] });
  assert.equal(figures[0].characterId, null);
});

test("scene saves keep an optional camera; older saves still parse", () => {
  const old = savedSceneSchema.parse({ ...base, scope: "scene", figures: [figure] });
  assert.equal(old.camera, undefined);
  assert.equal(savedSceneCamera(old), null);
  assert.equal("camera" in savedPayload(old), false);

  const withCamera = savedSceneSchema.parse({ ...base, scope: "scene", figures: [figure], camera: live });
  assert.deepEqual(withCamera.camera, live);
  assert.deepEqual(savedPayload(withCamera).camera, live);
  assert.deepEqual(savedSceneCamera(withCamera), live);

  assert.equal(savedSceneSchema.safeParse({ ...base, scope: "scene", figures: [figure], camera: { ...live, fov: 200 } }).success, false);
  // Figure and camera scopes are unchanged.
  assert.equal(savedSceneCamera(savedSceneSchema.parse({ ...base, scope: "camera", camera: live })), null);
});

test("a restore before the canvas registers waits, then applies once", () => {
  const queue = cameraRestoreQueue();
  const applied = [];
  queue.restore({ ...live, fov: 20 });
  queue.restore(live); // the latest wins
  queue.register({ restore: (camera) => applied.push(camera) });
  assert.deepEqual(applied, [live]);
  queue.register({ restore: (camera) => applied.push(camera) }); // re-registration does not replay
  assert.equal(applied.length, 1);
  queue.restore(DEFAULT_POSE.camera);
  assert.deepEqual(applied, [live, DEFAULT_POSE.camera]);
});
