/* eslint-disable @typescript-eslint/no-require-imports */
// Genre of a published work and the record of whose work a picture was made from (bootstrap/0034).
// The database is a small stand-in; 0034_..._verify.sql checks the real functions.
// node --test scripts/test-work-genre.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const OWNER = "5b0f7a52-1c2d-4e3f-8a9b-0c1d2e3f4a5b", WORK = "11111111-1111-4111-8111-111111111111", SOURCE = "22222222-2222-4222-8222-222222222222";

let work, meta, migrated, calls;
const logs = [];
const missing = { code: "42703", message: "column generations.genre does not exist" };
function from(table) {
  let update = null; const filters = {};
  const run = () => {
    if (table === "characters") return { data: { meta }, error: null };
    if (!migrated && (!update || "genre" in update)) return { data: null, error: missing };
    if (filters.owner !== OWNER || filters.id !== WORK || (filters.kind && filters.kind !== work.kind)) return { data: null, error: null };
    if (update) Object.assign(work, update);
    return { data: { ...work }, error: null };
  };
  const q = { select: () => q, update: (value) => { update = value; return q; }, eq: (key, value) => { filters[key] = value; return q; },
    maybeSingle: async () => run(), then: (resolve) => resolve(run()) };
  return q;
}
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "next/server") return { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => ({ id: OWNER }) };
  if (name === "@/lib/supabase/server") return { serverSupabase: () => ({ from, rpc: async (fn, params) => { calls.push([fn, params]); return { data: null, error: migrated ? null : { code: "PGRST202" } }; } }) };
  if (name === "@/lib/server/log") return { logFailure: (scope, error) => logs.push([scope, error]) };
  if (name.startsWith("@/")) return load.call(this, path.join(__dirname, "..", name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};
const { PATCH } = require("../app/api/generations/[id]/visibility/route.ts");
const { followSourceSchema, recordFollow } = require("../lib/server/work-genre.ts");
const patch = (body) => PATCH({ json: async () => body }, { params: Promise.resolve({ id: WORK }) });
function reset() { work = { id: WORK, kind: "pose", visibility: "private", genre: null, character_id: "c" }; meta = { creation: { genre: { picks: ["판타지"], custom: [] } } }; migrated = true; calls = []; logs.length = 0; }

test("publishing takes the character's genre once; the author's choice wins and stays", async () => {
  reset();
  assert.deepEqual((await patch({ visibility: "with_image" })).body, { id: WORK, visibility: "with_image", genre: "fantasy" });
  assert.deepEqual((await patch({ visibility: "with_image", genre: "sf" })).body.genre, "sf");
  assert.equal((await patch({ visibility: "composition" })).body.genre, "sf");
  assert.equal((await patch({ visibility: "with_image", genre: "cooking" })).status, 400);
});

test("a picture of a character can be made private but never public", async () => {
  reset(); work.kind = "concept"; work.visibility = "with_image";
  for (const visibility of ["with_image", "composition"]) assert.equal((await patch({ visibility })).status, 404);
  assert.equal(work.visibility, "with_image");
  assert.equal((await patch({ visibility: "private" })).status, 200);
  assert.equal(work.visibility, "private");
});

test("a private work gets no genre by itself, an imported character none at all", async () => {
  reset();
  assert.equal((await patch({ visibility: "private" })).body.genre, null);
  meta = {};
  assert.equal((await patch({ visibility: "with_image" })).body.genre, null);
});

test("before 0034 publishing and generating work as before, without a log line", async () => {
  reset(); migrated = false;
  assert.deepEqual(await patch({ visibility: "with_image" }), { body: { id: WORK, visibility: "with_image" }, status: 200 });
  await recordFollow(OWNER, WORK, { kind: "result", id: SOURCE, mode: "full", characterChanged: true, edited: false });
  assert.deepEqual(logs, []);
});

test("a follow names the work and how it was used; anything else in the request is refused", async () => {
  reset();
  const source = { kind: "result", id: SOURCE, mode: "full", characterChanged: true, edited: false };
  await recordFollow(OWNER, WORK, source);
  assert.deepEqual(calls[0], ["record_generation_follow", { p_owner: OWNER, p_generation: WORK, p_source_kind: "result", p_source_id: SOURCE, p_mode: "full", p_character_changed: true, p_edited: false }]);
  assert.equal(followSourceSchema.safeParse(source).success, true);
  for (const bad of [undefined, { ...source, id: "x" }, { ...source, owner: OWNER }, { ...source, mode: "all" }]) assert.equal(followSourceSchema.safeParse(bad).success, false);
});
