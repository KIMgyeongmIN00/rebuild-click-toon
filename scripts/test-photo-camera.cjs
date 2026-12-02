/* eslint-disable @typescript-eslint/no-require-imports */
// Photo camera estimate to the workroom camera: node --test scripts/test-photo-camera.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
const THREE = require("three");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { photoCameraState, LENS_FOV } = require("../lib/pose/photo-camera.ts");
const { poseAnchors } = require("../lib/pose/pose-silhouette.ts");
const { createUltimateRigPose } = require("../lib/pose/ultimate-rig.ts");

const figure = (x, z = 0, extra = {}) => ({ id: `f${x}`, characterId: null, bones: {}, ultimateRigPose: createUltimateRigPose(), position: [x, 0, z], rotationY: 0, scale: 1, ...extra });
const estimate = (extra) => ({ framing: "full_body", azimuthDegrees: 50, elevationDegrees: 0, confidence: 0.8, ...extra });
const angle = (state) => Math.atan2(state.position[1] - state.target[1], state.position[2] - state.target[2]) * 180 / Math.PI;
const distance = (state) => Math.hypot(...state.position.map((value, i) => value - state.target[i]));
const view = (extra) => ({ fov: 50, frameAspect: 3 / 4, viewAspect: 3 / 4, imageAspect: 3 / 4, ...extra });
const standing = { centerX: 0.5, heightRatio: 0.9 };

/** World position of a figure's anchor, as the scene places the figure. */
function worldAnchor(f, name) {
  const local = new THREE.Vector3(...poseAnchors(f.ultimateRigPose)[name]).multiplyScalar(f.scale);
  return local.applyAxisAngle(new THREE.Vector3(0, 1, 0), f.rotationY).add(new THREE.Vector3(...f.position));
}

/** A three.js camera from a state, for a canvas of the given aspect. */
function cameraOf(state, aspect) {
  const camera = new THREE.PerspectiveCamera(state.fov, aspect, 0.01, 100);
  camera.position.set(...state.position);
  camera.lookAt(new THREE.Vector3(...state.target));
  camera.updateMatrixWorld();
  return camera;
}

/** Where a world point lands in the output frame, as image-style [x, y] fractions (top-left origin). */
function onFrame(point, camera, frameAspect) {
  const ndc = point.clone().project(camera);
  // The frame is the largest frameAspect box centered in the canvas.
  const scaleX = Math.min(1, frameAspect / camera.aspect), scaleY = Math.min(1, camera.aspect / frameAspect);
  return [(ndc.x / scaleX + 1) / 2, (1 - ndc.y / scaleY) / 2];
}

/** The photo: a "true" camera looks at the figures; their head and pelvis give the screen anchors. */
function photoOf(figures, truth, imageAspect) {
  const camera = cameraOf(truth, imageAspect);
  // Standing height as a fraction of the photo's height at the camera's distance.
  const heightRatio = 1.7 / (2 * Math.tan(truth.fov * Math.PI / 360) * distance(truth));
  const at = (f, name) => onFrame(worldAnchor(f, name), camera, imageAspect);
  return figures.map((f) => ({ figure: f, screen: { centerX: 0.5, heightRatio, headTop: at(f, "headTop"), head: at(f, "head"), pelvis: at(f, "pelvis"), feet: at(f, "feet") } }));
}
const near = (actual, expected, tolerance, label) => assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected}`);
const orbit = (target, distance, elevationDegrees, fov = 50) => {
  const e = elevationDegrees * Math.PI / 180;
  return { target, position: [target[0], target[1] + Math.sin(e) * distance, target[2] + Math.cos(e) * distance], fov };
};

test("the photo's height angle reaches the camera; left-right stays in the figures' yaw", () => {
  for (const elevation of [0, 40, -25]) {
    const state = photoCameraState(estimate({ elevationDegrees: elevation }), [{ figure: figure(0), screen: { ...standing, head: [0.5, 0.12], pelvis: [0.5, 0.48] } }], view());
    near(angle(state), elevation, 0.5, "elevation");
    near(state.position[0], state.target[0], 1e-9, "camera stays in front, not at the photo azimuth");
    assert.equal(state.fov, 50);
  }
});

test("the head and pelvis land where the photo has them: size, placement and margins", () => {
  const cases = [
    { label: "full body filling the frame, almost no headroom", truth: orbit([0, 0.85, 0], 3.3, 0) },
    { label: "close-up of the head and shoulders", truth: orbit([0, 1.55, 0], 0.9, 5) },
    { label: "upper body seen from high above", truth: orbit([0, 1.2, 0], 2, 45) },
    { label: "low angle looking up", truth: orbit([0, 1.1, 0], 2.6, -25) },
    { label: "person in the left third with space on the right", truth: orbit([0.6, 0.9, 0], 4, 10) },
  ];
  for (const { label, truth } of cases) {
    const figures = [figure(0)];
    const subjects = photoOf(figures, truth, 3 / 4);
    const state = photoCameraState(estimate({ elevationDegrees: Math.atan2(truth.position[1] - truth.target[1], truth.position[2] - truth.target[2]) * 180 / Math.PI }), subjects, view());
    const camera = cameraOf(state, 3 / 4);
    for (const name of ["head", "pelvis"]) {
      const [x, y] = onFrame(worldAnchor(figures[0], name), camera, 3 / 4);
      const expected = subjects[0].screen[name];
      near(x, expected[0], 0.01, `${label} ${name} x`);
      near(y, expected[1], 0.01, `${label} ${name} y`);
    }
    // The orbit target may be any point on the same line of sight; the camera itself must match.
    state.position.forEach((value, i) => near(value, truth.position[i], distance(truth) * 0.03, `${label} camera position ${i}`));
  }
});

test("a back view keeps the figure turned away from the front camera", () => {
  const back = figure(0, 0, { rotationY: Math.PI });
  const truth = orbit([0, 0.9, 0], 3.4, 0);
  const state = photoCameraState(estimate({ azimuthDegrees: 180 }), photoOf([back], truth, 3 / 4), view());
  assert.ok(state.position[2] > 0, "camera in front (+z) of the scene");
  // The rig faces +z unturned, so a figure turned by pi faces away from this camera.
  assert.ok(Math.cos(back.rotationY) < 0);
});

test("a canvas narrower than the frame and a photo of another shape keep the composition", () => {
  const figures = [figure(0)];
  const truth = orbit([0, 0.85, 0], 3.3, 0);
  const subjects = photoOf(figures, truth, 3 / 4);
  // Phone canvas narrower than the 3:4 frame: the frame is shorter than the canvas.
  const phone = photoCameraState(estimate({}), subjects, view({ viewAspect: 0.5 }));
  const [, headY] = onFrame(worldAnchor(figures[0], "head"), cameraOf(phone, 0.5), 3 / 4);
  near(headY, subjects[0].screen.head[1], 0.01, "head y on a narrow canvas");
  // A 16:9 photo in a 3:4 frame: same height, sides cropped, person kept in.
  const wide = photoOf(figures, { ...truth, target: [1.2, 0.85, 0], position: [1.2, 0.85, 3.3] }, 16 / 9);
  const cropped = photoCameraState(estimate({}), wide, view({ imageAspect: 16 / 9 }));
  const [x, y] = onFrame(worldAnchor(figures[0], "head"), cameraOf(cropped, 3 / 4), 3 / 4);
  near(y, wide[0].screen.head[1], 0.01, "head y in a cropped photo");
  assert.ok(x > 0.05 && x < 0.95, `head kept inside the crop: ${x}`);
});

test("the estimated lens sets the field of view", () => {
  const subjects = [{ figure: figure(0), screen: { ...standing, head: [0.5, 0.1], pelvis: [0.5, 0.5] } }];
  const wide = photoCameraState(estimate({ lens: "wide" }), subjects, view());
  const tele = photoCameraState(estimate({ lens: "telephoto" }), subjects, view());
  assert.equal(wide.fov, LENS_FOV.wide);
  assert.equal(tele.fov, LENS_FOV.telephoto);
  assert.ok(distance(tele) > distance(wide) * 2, "a telephoto shot stands farther back for the same framing");
});

test("two people land at their own places", () => {
  const figures = [figure(-0.6, 0), figure(0.6, -0.4, { rotationY: Math.PI })];
  const truth = orbit([0, 0.9, 0], 4.5, 15);
  const subjects = photoOf(figures, truth, 1);
  const state = photoCameraState(estimate({ elevationDegrees: 15 }), subjects, view({ frameAspect: 1, viewAspect: 1, imageAspect: 1 }));
  const camera = cameraOf(state, 1);
  subjects.forEach(({ figure: f, screen }) => {
    const [x, y] = onFrame(worldAnchor(f, "head"), camera, 1);
    near(x, screen.head[0], 0.01, "head x");
    near(y, screen.head[1], 0.01, "head y");
  });
});

test("a close-up keeps the visible head where the photo has it when guessed cropped points disagree", () => {
  const figures = [figure(0)];
  const truth = orbit([0, 1.5, 0], 0.9, 15);
  const [subject] = photoOf(figures, truth, 3 / 4);
  // A person's proportions put the cropped pelvis and feet much lower than the mannequin's do.
  const screen = { ...subject.screen, pelvis: [0.5, subject.screen.pelvis[1] + 0.9], feet: [0.5, subject.screen.feet[1] + 2] };
  const state = photoCameraState(estimate({ elevationDegrees: 15 }), [{ figure: figures[0], screen }], view());
  const camera = cameraOf(state, 3 / 4);
  for (const name of ["headTop", "head"]) near(onFrame(worldAnchor(figures[0], name), camera, 3 / 4)[1], screen[name][1], 0.02, `${name} y`);
});

test("anchors too close together take the distance from the standing height", () => {
  const subjects = [{ figure: figure(0), screen: { centerX: 0.5, heightRatio: 0.5, head: [0.5, 0.3], pelvis: [0.5, 0.31] } }];
  const state = photoCameraState(estimate({}), subjects, view());
  const half = Math.tan(25 * Math.PI / 180);
  near(distance(state), 1.7 / (2 * half * 0.5), 0.01, "distance from heightRatio");
});

test("answers without anchors fall back to the framing presets", () => {
  const full = photoCameraState(estimate({}), [{ figure: figure(0), screen: standing }], view({ frameAspect: 2 / 3, viewAspect: 2 / 3 }));
  const upper = photoCameraState(estimate({ framing: "upper_body" }), [{ figure: figure(0), screen: standing }], view({ frameAspect: 2 / 3, viewAspect: 2 / 3 }));
  const portrait = photoCameraState(estimate({ framing: "portrait" }), [{ figure: figure(0), screen: standing }], view({ frameAspect: 2 / 3, viewAspect: 2 / 3 }));
  assert.ok(distance(full) > distance(upper) && distance(upper) >= distance(portrait));
  assert.ok(full.target[1] < upper.target[1] && upper.target[1] < portrait.target[1]);
});

test("nothing to frame gives no camera", () => {
  assert.equal(photoCameraState(estimate({}), [], view()), null);
});
