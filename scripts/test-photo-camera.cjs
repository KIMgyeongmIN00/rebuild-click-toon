/* eslint-disable @typescript-eslint/no-require-imports */
// Photo camera estimate to the workroom camera: node --test scripts/test-photo-camera.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { photoCameraState } = require("../lib/pose/photo-camera.ts");
const { createUltimateRigPose } = require("../lib/pose/ultimate-rig.ts");

const figure = (x, z = 0) => ({ id: `f${x}`, characterId: null, bones: {}, ultimateRigPose: createUltimateRigPose(), position: [x, 0, z], rotationY: 0, scale: 1 });
const estimate = (extra) => ({ framing: "full_body", azimuthDegrees: 50, elevationDegrees: 0, confidence: 0.8, ...extra });
const angle = (state) => Math.atan2(state.position[1] - state.target[1], state.position[2] - state.target[2]) * 180 / Math.PI;
const distance = (state) => Math.hypot(...state.position.map((value, i) => value - state.target[i]));

test("the photo's height angle reaches the camera; left-right stays in the figures' yaw", () => {
  const level = photoCameraState(estimate({}), [figure(0)], 2 / 3, 50);
  const high = photoCameraState(estimate({ elevationDegrees: 40 }), [figure(0)], 2 / 3, 50);
  const low = photoCameraState(estimate({ elevationDegrees: -25 }), [figure(0)], 2 / 3, 50);
  assert.ok(Math.abs(angle(level)) < 0.5);
  assert.ok(Math.abs(angle(high) - 40) < 0.5);
  assert.ok(Math.abs(angle(low) + 25) < 0.5);
  for (const state of [level, high, low]) assert.equal(state.position[0], state.target[0], "camera stays in front, not at the photo azimuth");
  assert.equal(level.fov, 50);
});

test("tighter framings come closer and look higher on the body", () => {
  const full = photoCameraState(estimate({}), [figure(0)], 2 / 3, 50);
  const upper = photoCameraState(estimate({ framing: "upper_body" }), [figure(0)], 2 / 3, 50);
  const portrait = photoCameraState(estimate({ framing: "portrait" }), [figure(0)], 2 / 3, 50);
  // On a tall frame the body's width decides, so a portrait is no farther than upper body.
  assert.ok(distance(full) > distance(upper) && distance(upper) >= distance(portrait));
  assert.ok(full.target[1] < upper.target[1] && upper.target[1] < portrait.target[1]);
});

test("two people are centered and both fit", () => {
  const one = photoCameraState(estimate({}), [figure(0)], 1, 50);
  const two = photoCameraState(estimate({}), [figure(-1, 0.4), figure(1, -0.4)], 1, 50);
  assert.equal(two.target[0], 0);
  assert.equal(two.target[2], 0);
  assert.ok(distance(two) > distance(one));
});

test("nothing to frame gives no camera", () => {
  assert.equal(photoCameraState(estimate({}), [], 1, 50), null);
});
