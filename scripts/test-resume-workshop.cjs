/* eslint-disable @typescript-eslint/no-require-imports */
// QA-12 "작업실에서 이어하기": a stored generation maps to a workroom scene
// (old rows, deleted characters, retries), the route is owner-only and
// read-only, and the stored row is never changed.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Module = require("node:module");
const { test, beforeEach } = require("node:test");
const ts = require("typescript");

process.chdir(path.resolve(__dirname, ".."));
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.resolve(name.slice(2)) : name, ...args);
};
const transpile = (source) => ts.transpileModule(source,
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
require.extensions[".ts"] = (mod, filename) => mod._compile(transpile(fs.readFileSync(filename, "utf8")), filename);

const { resumeSnapshot, resumeCharacterIds, resumedPose, isSceneEdited, resumeErrorMessage } = require("../lib/pose/resume-scene.ts");
const { DEFAULT_POSE, parsePoseState } = require("../types/pose.ts");

const live = { position: [1.25, 0.8, 2.1], target: [0.1, 0.95, -0.2], fov: 35 };
const rig = DEFAULT_POSE.figures[0].ultimateRigPose;
const figure = (id, characterId, extra = {}) => ({ id, characterId, bones: {}, ultimateRigPose: structuredClone(rig), position: [0.4, 0, -0.2], rotationY: 0.7, scale: 1.2, ...extra });
// A post-QA-01 two-figure row as app/api/generate stores it.
const storedPose = () => ({
  modelId: "skinned-v3",
  figures: [figure("a", "char-1"), figure("b", "char-2", { position: [-0.5, 0, 0], rotationY: -0.7, scale: 0.9 })],
  light2d: { x: 0.3, y: -0.2, intensity: 2.4, color: "#ffeecc" },
  camera: live,
  distortion: { type: "fisheye", strength: 0.7 },
  renderMode: "sketch",
  style: "line_basic",
  background: "white",
  mannequinColors: true,
  aspect: "9:16",
});
const deepFreeze = (value) => { if (value && typeof value === "object") { Object.values(value).forEach(deepFreeze); Object.freeze(value); } return value; };

test("a finished generation maps to its whole scene", () => {
  const row = { kind: "pose", pose: storedPose(), extra_prompt: "비 오는 골목" };
  const result = resumeSnapshot(row, new Set(["char-1", "char-2"]));
  assert.equal(result.ok, true);
  const { pose, extraPrompt, camera, unassigned } = result.snapshot;
  assert.deepEqual(pose.figures.map((f) => [f.id, f.characterId, f.position, f.rotationY, f.scale]),
    [["a", "char-1", [0.4, 0, -0.2], 0.7, 1.2], ["b", "char-2", [-0.5, 0, 0], -0.7, 0.9]]);
  assert.deepEqual(pose.figures[0].ultimateRigPose, rig);
  assert.equal(pose.aspect, "9:16");
  assert.deepEqual(pose.distortion, { type: "fisheye", strength: 0.7 });
  assert.equal(pose.style, "line_basic");
  assert.equal(pose.renderMode, "sketch");
  assert.equal(pose.background, "white");
  assert.deepEqual(pose.light2d, { x: 0.3, y: -0.2, intensity: 2.4, color: "#ffeecc" });
  assert.equal("mannequinColors" in pose, false);
  assert.equal(extraPrompt, "비 오는 골목");
  assert.deepEqual(camera, live);
  assert.equal(unassigned, 0);
});

test("a deleted character leaves its figure unassigned and is counted", () => {
  const result = resumeSnapshot({ pose: storedPose(), extra_prompt: null }, new Set(["char-2"]));
  assert.equal(result.ok, true);
  assert.deepEqual(result.snapshot.pose.figures.map((f) => f.characterId), [null, "char-2"]);
  assert.equal(result.snapshot.unassigned, 1);
  assert.equal(result.snapshot.extraPrompt, "");
  assert.deepEqual(resumeCharacterIds(storedPose()), ["char-1", "char-2"]);
  assert.deepEqual(resumeCharacterIds({}), []);
});

test("old rows without a camera, landmarks or style still open; a pre-QA-01 default camera opens as the default framing", () => {
  const old = storedPose();
  delete old.camera; delete old.style; delete old.background; delete old.mannequinColors;
  const noCamera = resumeSnapshot({ pose: old }, new Set(["char-1", "char-2"]));
  assert.equal(noCamera.ok, true);
  assert.deepEqual(noCamera.snapshot.camera, DEFAULT_POSE.camera);
  assert.notEqual(noCamera.snapshot.camera, DEFAULT_POSE.camera, "a copy, never the shared default");
  assert.equal(noCamera.snapshot.pose.style, undefined);
  const stale = resumeSnapshot({ pose: { ...storedPose(), camera: DEFAULT_POSE.camera } }, new Set());
  assert.deepEqual(stale.snapshot.camera, DEFAULT_POSE.camera);
});

test("concept art, broken poses, the old rig and 3-figure scenes do not open", () => {
  assert.deepEqual(resumeSnapshot({ kind: "concept", pose: {} }, new Set()), { ok: false, code: "SCENE_UNAVAILABLE" });
  assert.deepEqual(resumeSnapshot({ kind: "pose", pose: {} }, new Set()), { ok: false, code: "SCENE_UNAVAILABLE" });
  assert.deepEqual(resumeSnapshot({ pose: null }, new Set()), { ok: false, code: "SCENE_UNAVAILABLE" });
  assert.deepEqual(resumeSnapshot({ pose: { bones: {}, rootPosition: [0, 0, 0] } }, new Set()), { ok: false, code: "SCENE_UNSUPPORTED" });
  const skinned = storedPose(); delete skinned.figures[0].ultimateRigPose;
  assert.deepEqual(resumeSnapshot({ pose: skinned }, new Set()), { ok: false, code: "SCENE_UNSUPPORTED" });
  const three = storedPose(); three.figures.push(figure("c", null));
  assert.deepEqual(resumeSnapshot({ pose: three }, new Set()), { ok: false, code: "SCENE_UNSUPPORTED" });
  assert.match(resumeErrorMessage(409, "SCENE_UNSUPPORTED"), /예전 방식/);
  assert.match(resumeErrorMessage(404), /찾지 못했어요/);
});

test("a quality retry, a verbatim copy of its source, opens the same scene as the root", () => {
  // enqueue_quality_retry copies pose and extra_prompt from the source row.
  const root = { kind: "pose", pose: storedPose(), extra_prompt: "x" };
  const retry = { kind: "pose", pose: structuredClone(root.pose), extra_prompt: root.extra_prompt };
  const chars = new Set(["char-1", "char-2"]);
  assert.deepEqual(resumeSnapshot(retry, chars), resumeSnapshot(root, chars));
});

test("the stored row is never changed, and editing the scene afterwards does not reach it", () => {
  const row = deepFreeze({ kind: "pose", pose: storedPose(), extra_prompt: "x" });
  const before = JSON.stringify(row);
  const { snapshot } = resumeSnapshot(row, new Set(["char-2"]));
  const next = resumedPose(DEFAULT_POSE, snapshot);
  next.figures[0].position[0] = 9;
  next.figures[0].ultimateRigPose = null;
  snapshot.pose.figures[1].scale = 2;
  assert.equal(JSON.stringify(row), before);
});

test("the next workroom scene keeps the current pose.camera; the view goes through restore()", () => {
  const { snapshot } = resumeSnapshot({ pose: storedPose() }, new Set());
  const current = { ...DEFAULT_POSE, camera: { position: [3, 2, 1], target: [0, 1, 0], fov: 40 } };
  const next = resumedPose(current, snapshot);
  assert.deepEqual(next.camera, current.camera);
  assert.deepEqual(next.figures, snapshot.pose.figures);
  assert.notEqual(next.figures, snapshot.pose.figures);
  assert.equal(next.aspect, "9:16");
});

test("only a changed scene or a typed instruction counts as edited", () => {
  assert.equal(isSceneEdited(DEFAULT_POSE, ""), false);
  // The scene as the workroom reloads it from localStorage.
  assert.equal(isSceneEdited(parsePoseState(JSON.parse(JSON.stringify(DEFAULT_POSE))), "  "), false);
  // Auto-assigned characters, a pose.camera value and render flags are not the user's work.
  assert.equal(isSceneEdited({ ...DEFAULT_POSE, camera: live, mannequinColors: false,
    figures: [{ ...DEFAULT_POSE.figures[0], characterId: "char-1" }] }, ""), false);
  assert.equal(isSceneEdited(DEFAULT_POSE, "웃는 얼굴"), true);
  assert.equal(isSceneEdited({ ...DEFAULT_POSE, aspect: "1:1" }, ""), true);
  assert.equal(isSceneEdited({ ...DEFAULT_POSE, figures: [{ ...DEFAULT_POSE.figures[0], position: [0.3, 0, 0] }] }, ""), true);
  const { snapshot } = resumeSnapshot({ pose: storedPose() }, new Set());
  assert.equal(isSceneEdited(snapshot.pose, ""), true);
});

// ── The route, with an in-memory database that records every write ──

let user, rows, characters, writes, queries, shared;
const db = {
  from(table) {
    const filters = [];
    const query = {
      select() { return this; },
      eq(key, value) { filters.push((row) => row[key] === value); queries.push([table, "eq", key, value]); return this; },
      in(key, values) { filters.push((row) => values.includes(row[key])); return this; },
      is(key, value) { filters.push((row) => (row[key] ?? null) === value); return this; },
      insert() { writes.push([table, "insert"]); return this; },
      update() { writes.push([table, "update"]); return this; },
      upsert() { writes.push([table, "upsert"]); return this; },
      delete() { writes.push([table, "delete"]); return this; },
      async maybeSingle() { return { data: (table === "generations" ? rows : characters).find((row) => filters.every((f) => f(row))) ?? null, error: null }; },
      then(done, fail) { return Promise.resolve({ data: characters.filter((row) => filters.every((f) => f(row))), error: null }).then(done, fail); },
    };
    return query;
  },
  async rpc(name) { writes.push(["rpc", name]); return { data: null, error: null }; },
};
const mocks = {
  "next/server": { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } },
  "@/lib/supabase/server": { serverSupabase: () => db },
  "@/lib/supabase/session": { getSessionUser: async () => user },
  "@/lib/server/character-access": { sharedCharacters: async (_sb, userId, ids) => shared.filter((c) => c.user === userId && ids.includes(c.id)) },
  "@/lib/pose/resume-scene": require("../lib/pose/resume-scene.ts"),
};
const sandbox = { exports: {}, console: { error: () => {} }, require: (name) => name in mocks ? mocks[name] : require(name) };
vm.runInNewContext(transpile(fs.readFileSync("app/api/generations/[id]/scene/route.ts", "utf8")), sandbox);
const { GET } = sandbox.exports;
const open = (id) => GET({}, { params: Promise.resolve({ id }) });
const ID = "11111111-2222-3333-4444-555555555555";
const RETRY = "11111111-2222-3333-4444-666666666666";

beforeEach(() => {
  user = { id: "owner" };
  rows = [
    { id: ID, owner: "owner", kind: "pose", status: "done", pose: storedPose(), extra_prompt: "x" },
    { id: RETRY, owner: "owner", kind: "pose", status: "done", pose: storedPose(), extra_prompt: "x" },
  ];
  characters = [
    { id: "char-1", owner: "owner", deleted_at: "2026-12-01T00:00:00Z" },
    { id: "char-2", owner: "owner", deleted_at: null },
    // Another user's character with the same id must never count as live.
    { id: "char-1", owner: "intruder", deleted_at: null },
  ];
  writes = []; queries = []; shared = [];
});

test("the owner gets the scene; deleted characters come back unassigned; nothing is written", async () => {
  const before = JSON.stringify(rows);
  const response = await open(ID);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.scene.pose.figures.map((f) => f.characterId), [null, "char-2"]);
  assert.equal(response.body.scene.unassigned, 1);
  assert.deepEqual(response.body.scene.camera, live);
  assert.equal(response.body.scene.extraPrompt, "x");
  assert.deepEqual(writes, []);
  assert.equal(JSON.stringify(rows), before);
  assert.ok(queries.some(([table, , key, value]) => table === "characters" && key === "owner" && value === "owner"));
});

test("a saved shared character stays assigned; one the member may not use does not", async () => {
  characters = [{ id: "char-2", owner: "owner", deleted_at: null }];
  shared = [{ user: "intruder", id: "char-1" }];
  assert.deepEqual((await open(ID)).body.scene.pose.figures.map((f) => f.characterId), [null, "char-2"]);
  shared = [{ user: "owner", id: "char-1" }];
  assert.deepEqual((await open(ID)).body.scene.pose.figures.map((f) => f.characterId), ["char-1", "char-2"]);
});

test("a retry row opens like its root", async () => {
  assert.deepEqual((await open(RETRY)).body, (await open(ID)).body);
});

test("another user's generation is 404, signed-out is 401, bad ids and unfinished rows are 404", async () => {
  user = { id: "intruder" };
  assert.equal((await open(ID)).status, 404);
  user = null;
  assert.equal((await open(ID)).status, 401);
  user = { id: "owner" };
  assert.equal((await open("not-a-uuid")).status, 404);
  rows[0].status = "processing";
  assert.equal((await open(ID)).status, 404);
  assert.deepEqual(writes, []);
});

test("concept art answers 409 with a stable code", async () => {
  rows[0] = { ...rows[0], kind: "concept", pose: {} };
  const response = await open(ID);
  assert.equal(response.status, 409);
  assert.equal(response.body.code, "SCENE_UNAVAILABLE");
  assert.deepEqual(writes, []);
});
