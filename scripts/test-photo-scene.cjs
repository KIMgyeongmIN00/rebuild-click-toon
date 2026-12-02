/* eslint-disable @typescript-eslint/no-require-imports */
// Photo people to scene figures: node --test scripts/test-photo-scene.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { buildPhotoFigures, parsePhotoAnalysis } = require("../lib/pose/photo-scene.ts");

const pose = (joints) => ({ rigVersion: "ultimate-bony/v1", rotationSpace: "bone-local-xyz-radians", joints });
const grounded = { support: "grounded", clearanceRatio: 0 };
const person = (centerX, facingDegrees = 0, extra = {}) => ({ pose: pose({ head: [0.2, 0, 0] }), placement: grounded, screen: { centerX, heightRatio: 0.85 }, facingDegrees, depth: 0, ...extra });
const camera = (azimuthDegrees) => ({ framing: "full_body", azimuthDegrees, elevationDegrees: 0, confidence: 0.8 });
let ids = 0;
const newId = () => `new-${ids++}`;
const round = (values) => values.map((value) => Math.round(value * 100) / 100 || 0);

test("front view: left-to-right in the photo becomes -x to +x, reusing figure ids and scales", () => {
  const existing = [{ id: "keep", characterId: "old", bones: { a: [1, 0, 0] }, ultimateRigPose: pose({ wrist_l: [1, 0, 0] }), position: [5, 1, 5], rotationY: 2, scale: 1.2 }];
  const figures = buildPhotoFigures({ camera: camera(0), people: [person(0.3), person(0.7, 180)] }, [{ include: true, characterId: "kai" }, { include: true, characterId: null }], existing, 1, newId);
  assert.equal(figures.length, 2);
  assert.deepEqual(figures.map((figure) => figure.id), ["keep", "new-0"]);
  assert.deepEqual(figures.map((figure) => figure.characterId), ["kai", null]);
  assert.deepEqual(figures.map((figure) => figure.scale), [1.2, 1]);
  // 0.4 of the width at 1.7/0.85 = 2 units per image height, square image.
  assert.deepEqual(round(figures[0].position), [-0.4, 0, 0]);
  assert.deepEqual(round(figures[1].position), [0.4, 0, 0]);
  assert.equal(Math.abs(figures[1].rotationY), Math.PI, "facing back (±180 is the same yaw)");
  // The previous pose and legacy bones do not leak into the photo pose.
  assert.deepEqual(figures[0].ultimateRigPose.joints, { head: [0.2, 0, 0] });
  assert.deepEqual(figures[0].bones, {});
});

test("profile camera: people still line up left to right, turned to the photo's angle; the gap is clamped", () => {
  const figures = buildPhotoFigures({ camera: camera(-90), people: [person(0.45), person(0.5, 180)] }, [{ include: true, characterId: null }, { include: true, characterId: null }], [], 1, newId);
  // A 0.1-unit gap is widened to the minimum spacing, split around the center.
  assert.deepEqual(round(figures[0].position), [-0.4, 0, 0]);
  assert.deepEqual(round(figures[1].position), [0.4, 0, 0]);
  // Seen from the subject's right (-90): person 1 turns +90 to face screen right, person 2 faces back.
  assert.deepEqual(figures.map((figure) => Math.round(figure.rotationY * 180 / Math.PI)), [90, -90]);
  const far = buildPhotoFigures({ camera: camera(0), people: [person(0), person(1)] }, [{ include: true, characterId: null }, { include: true, characterId: null }], [], 4, newId);
  assert.deepEqual(round(far.map((figure) => figure.position[0])), [-2, 2]);
});

test("a person left out is skipped; one person stands at the center; airborne lifts the figure", () => {
  const figures = buildPhotoFigures({ camera: camera(30), people: [person(0.2), person(0.8, 40, { placement: { support: "airborne", clearanceRatio: 0.5 } })] }, [{ include: false, characterId: "kai" }, { include: true, characterId: "mina" }], [], 1, newId);
  assert.equal(figures.length, 1);
  assert.equal(figures[0].characterId, "mina");
  assert.deepEqual(round(figures[0].position), [0, 0.85, 0]);
  // Facing 40 relative to person 1, camera 30 toward person 1's left: 10 left of the camera's view.
  assert.equal(Math.round(figures[0].rotationY * 180 / Math.PI), 10);
  assert.deepEqual(buildPhotoFigures({ camera: camera(0), people: [person(0.5)] }, [{ include: false, characterId: null }], [], 1, newId), []);
});

test("one person behind another stays behind instead of being pushed sideways", () => {
  const front = person(0.5);
  const behind = person(0.52, 0, { depth: 0.3 });
  const figures = buildPhotoFigures({ camera: camera(0), people: [front, behind] }, [{ include: true, characterId: null }, { include: true, characterId: null }], [], 1, newId);
  // 0.3 figure heights apart front to back (0.51 units), centered; sideways only the small real gap.
  const [nearZ, farZ] = figures.map((figure) => figure.position[2]);
  assert.ok(Math.abs(nearZ - 0.255) < 0.002 && Math.abs(farZ + 0.255) < 0.002, `${nearZ} ${farZ}`);
  assert.ok(Math.abs(figures[1].position[0] - figures[0].position[0]) < 0.2);
  // Side by side at the same distance still keeps the minimum gap.
  const pair = buildPhotoFigures({ camera: camera(0), people: [person(0.5), person(0.52)] }, [{ include: true, characterId: null }, { include: true, characterId: null }], [], 1, newId);
  assert.deepEqual(round(pair.map((figure) => figure.position[0])), [-0.4, 0.4]);
});

test("parsePhotoAnalysis accepts the route's answer and rejects malformed people", () => {
  const answer = { camera: camera(0), people: [person(0.5)] };
  assert.deepEqual(parsePhotoAnalysis(answer).people[0].pose.joints, { head: [0.2, 0, 0] });
  assert.throws(() => parsePhotoAnalysis({ camera: camera(0), people: [] }));
  assert.throws(() => parsePhotoAnalysis({ camera: camera(0), people: [person(1.5)] }));
  assert.throws(() => parsePhotoAnalysis({ ...answer, pose: answer.people[0].pose }));
});

test("parsePhotoAnalysis keeps screen anchors and the lens, and still reads answers without them", () => {
  const withAnchors = { camera: { ...camera(0), lens: "telephoto" }, people: [{ ...person(0.5), screen: { centerX: 0.5, heightRatio: 1.4, head: [0.48, 0.1], pelvis: [0.5, 1.3] } }] };
  const parsed = parsePhotoAnalysis(withAnchors);
  assert.equal(parsed.camera.lens, "telephoto");
  assert.deepEqual(parsed.people[0].screen.pelvis, [0.5, 1.3]);
  assert.equal(parsePhotoAnalysis({ camera: camera(0), people: [person(0.5)] }).people[0].screen.head, undefined);
  assert.throws(() => parsePhotoAnalysis({ camera: camera(0), people: [{ ...person(0.5), screen: { centerX: 0.5, heightRatio: 1, head: [0.5, 9.5] } }] }));
});
