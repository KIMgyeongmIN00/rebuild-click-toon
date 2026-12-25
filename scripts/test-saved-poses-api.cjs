/* eslint-disable @typescript-eslint/no-require-imports */
// Saved poses: payload checks, thumbnails, public privacy and browser import.
// node --test scripts/test-saved-poses-api.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);

let user = { id: "me" };
const inserted = [];
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "next/server") return { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user && { user_metadata: { agreements: { age14: true, terms: true, privacy: true } }, ...user } };
  if (name === "@/lib/supabase/server") return { RESULT_BUCKET: "results", serverSupabase: () => ({ from: () => ({ insert: async (rows) => { inserted.push(...rows); return { error: null }; } }) }) };
  if (name.startsWith("@/")) return load.call(this, path.join(__dirname, "..", name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};
const { cleanPayload, decodeThumb, withoutCharacters } = require("../lib/server/saved-poses.ts");
const { POST: importPoses } = require("../app/api/saved-poses/import/route.ts");
const { createUltimateRigPose } = require("../lib/pose/ultimate-rig.ts");

const camera = { position: [0, 1.5, 5], target: [0, 1, 0], fov: 40 };
const figure = { id: "f1", characterId: "c-secret", bones: {}, ultimateRigPose: createUltimateRigPose(), position: [0, 0, 0], rotationY: 0, scale: 1 };

test("payloads are checked with the browser's saved pose schema", () => {
  assert.deepEqual(cleanPayload("camera", { camera }), { camera });
  assert.equal(cleanPayload("camera", { camera: { ...camera, fov: 500 } }), null);
  assert.equal(cleanPayload("scene", { figures: [] }), null, "a scene needs a figure");
  const scene = cleanPayload("scene", { figures: [figure], extra: "dropped" });
  assert.equal(scene.figures.length, 1);
  assert.equal("extra" in scene, false);
});

test("thumbnails must be small images", () => {
  assert.equal(decodeThumb("data:image/webp;base64,AAAA").type, "image/webp");
  assert.equal(decodeThumb("data:text/html;base64,AAAA"), null);
  assert.equal(decodeThumb(`data:image/png;base64,${Buffer.alloc(500 * 1024).toString("base64")}`), null);
});

test("public reads hide the owner's characters", () => {
  const entry = withoutCharacters({ scope: "scene", figures: [figure] });
  assert.equal(entry.figures[0].characterId, null);
  assert.equal(figure.characterId, "c-secret", "the input is not changed");
});

test("browser import keeps valid saves only, all private", async () => {
  const request = (items) => ({ json: async () => ({ items }) });
  user = null;
  assert.equal((await importPoses(request([]))).status, 401);
  user = { id: "me" };
  const response = await importPoses(request([
    { id: "a", name: "시점", scope: "camera", tags: ["액션"], camera, createdAt: 1700000000000, visibility: "with_image" },
    { id: "b", name: "망가짐", scope: "camera", camera: { fov: 1 } },
    { id: "c", name: "장면", scope: "scene", tags: [], figures: [figure] },
  ]));
  assert.equal(response.body.moved, 2);
  assert.deepEqual(inserted.map((row) => [row.name, row.owner, row.visibility]), [["시점", "me", "private"], ["장면", "me", "private"]]);
  assert.equal(inserted[0].created_at, new Date(1700000000000).toISOString());
});
