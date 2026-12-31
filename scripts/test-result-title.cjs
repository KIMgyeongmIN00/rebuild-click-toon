/* eslint-disable @typescript-eslint/no-require-imports */
// 내 작품 title: rule, owner-only write, and the list before bootstrap/0018 is applied.
// node --test scripts/test-result-title.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const OWNER = "5b0f7a52-1c2d-4e3f-8a9b-0c1d2e3f4a5b";
const OTHER = "6c1f8b63-2d3e-4f40-9bac-1d2e3f4a5b6c";
const WORK = "11111111-1111-4111-8111-111111111111";
const CHARACTER_PICTURE = "99999999-9999-4999-8999-999999999999";
const UNFINISHED = "88888888-8888-4888-8888-888888888888";

let user;
let rows;
let migrated;
let failure;
let writes;
const logs = [];

function from(table) {
  const filters = [];
  let columns = "";
  let patch = null;
  const run = () => {
    if (table === "characters") return { data: [], error: null };
    if (failure) return { data: null, error: failure };
    if (!migrated && patch && "title" in patch) return { data: null, error: { code: "PGRST204", message: "Could not find the 'title' column of 'generations' in the schema cache" } };
    if (!migrated && /\btitle\b/.test(columns)) return { data: null, error: { code: "42703", message: "column generations.title does not exist" } };
    const found = rows.filter((row) => filters.every((keep) => keep(row)));
    if (patch) found.forEach((row) => { writes.push(row.id); Object.assign(row, patch); });
    const names = columns.split(",");
    return { data: found.map((row) => Object.fromEntries(names.filter((name) => name in row).map((name) => [name, row[name]]))), error: null };
  };
  const chain = {
    select: (value) => { columns = value; return chain; },
    update: (value) => { patch = value; return chain; },
    eq: (col, value) => { filters.push((row) => row[col] === value); return chain; },
    in: () => chain, order: () => chain, limit: () => chain, lt: () => chain,
    maybeSingle: async () => { const result = run(); return { data: result.data?.[0] ?? null, error: result.error }; },
    then: (resolve) => resolve(run()),
  };
  return chain;
}

const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "next/server") return { NextResponse: { json: (body, init) => ({ body: JSON.parse(JSON.stringify(body)), status: init?.status ?? 200 }) }, NextRequest: class {} };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return { RESULT_BUCKET: "results", serverSupabase: () => ({ from }) };
  if (name === "@/lib/server/result-images") return { resultImages: async () => new Map() };
  if (name === "@/lib/server/character-access") return { sharedCharacters: async () => [] };
  if (name === "@/lib/server/feed") return { UUID: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i };
  if (name === "@/lib/server/log") return { logFailure: (scope) => logs.push(scope) };
  if (name.startsWith("@/")) return load.call(this, path.join(__dirname, "..", name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};

const { PATCH } = require("../app/api/generations/[id]/title/route.ts");
const { GET: listRoute } = require("../app/api/generations/route.ts");
const { resultTitleSchema } = require("../lib/generation/title.ts");
const { FRIENDLY } = require("../lib/ui/friendly-error.ts");

function reset() {
  user = { id: OWNER };
  migrated = true;
  failure = null;
  writes = [];
  logs.length = 0;
  const row = (id, extra) => ({ id, owner: OWNER, character_id: "c1", provider: "openai", model: "m", created_at: "2026-12-05T02:00:00+00:00", result_path: "c1/a.png", visibility: "private", extra_prompt: null, status: "done", kind: "pose", title: null, ...extra });
  rows = [row(WORK), row(UNFINISHED, { status: "processing" }), row(CHARACTER_PICTURE, { kind: "concept" })];
}
const send = (id, body) => PATCH({ json: async () => body }, { params: Promise.resolve({ id }) });
const list = () => listRoute({ nextUrl: new URL("https://app.example/api/generations") });

test("title rule: trimmed, one line, up to 40 characters, empty is null", () => {
  const read = (value) => { const parsed = resultTitleSchema.safeParse(value); return parsed.success ? parsed.data : "invalid"; };
  assert.equal(read("  첫 장면  "), "첫 장면");
  assert.equal(read("첫 장면\n"), "첫 장면");
  assert.equal(read(""), null);
  assert.equal(read("   "), null);
  assert.equal(read("가".repeat(40)), "가".repeat(40));
  assert.equal(read("😀".repeat(40)), "😀".repeat(40));
  for (const bad of ["가".repeat(41), "두\n줄", "두\r\n줄", "탭\t안", "두\u2028줄", "널\u0000값", 3, undefined]) assert.equal(read(bad), "invalid", JSON.stringify(bad));
});

test("a picture of a character is not a work: it is not listed and takes no title", async () => {
  reset();
  assert.deepEqual((await list()).body.items.map((item) => item.id), [WORK]);
  assert.equal((await send(CHARACTER_PICTURE, { title: "캐릭터" })).status, 404);
  assert.deepEqual(writes, []);
});

test("the owner sets, changes and removes a title", async () => {
  reset();
  assert.deepEqual(await send(WORK, { title: "  첫 장면 " }), { status: 200, body: { id: WORK, title: "첫 장면" } });
  assert.equal((await list()).body.items[0].title, "첫 장면");
  assert.equal((await send(WORK, { title: "두 번째" })).body.title, "두 번째");
  assert.equal((await send(WORK, { title: "  " })).body.title, null);
  await send(WORK, { title: "다시" });
  assert.equal((await send(WORK, { title: null })).body.title, null);
  assert.equal((await list()).body.items[0].title, null);
});

test("signed out, other members, unfinished results and bad input write nothing", async () => {
  reset();
  user = null;
  assert.equal((await send(WORK, { title: "x" })).status, 401);
  user = { id: OTHER };
  assert.equal((await send(WORK, { title: "x" })).status, 404);
  user = { id: OWNER };
  assert.equal((await send(UNFINISHED, { title: "x" })).status, 404);
  assert.equal((await send("not-an-id", { title: "x" })).status, 400);
  for (const body of [null, {}, { title: "가".repeat(41) }, { title: "두\n줄" }, { title: "x", owner: OTHER }]) {
    const res = await send(WORK, body);
    assert.deepEqual(res, { status: 400, body: { error: FRIENDLY.titleInvalid } }, JSON.stringify(body));
  }
  assert.deepEqual(writes, []);
});

test("a database failure answers with catalogue copy and is logged", async () => {
  reset();
  failure = { code: "XX000", message: "connection lost" };
  assert.deepEqual(await send(WORK, { title: "x" }), { status: 500, body: { error: FRIENDLY.titleSave } });
  assert.deepEqual(logs, ["generations title"]);
});

test("before 0018 the list still answers, without titles; saving says to try later", async () => {
  reset();
  migrated = false;
  rows.forEach((row) => delete row.title);
  const res = await list();
  assert.equal(res.status, 200);
  assert.equal(res.body.items.length, 1);
  // Absent (not null): the screen hides the title field.
  assert.ok(!("title" in res.body.items[0]));
  assert.deepEqual(await send(WORK, { title: "x" }), { status: 503, body: { error: FRIENDLY.titleSave } });
});

test("other list errors are not swallowed by the fallback", async () => {
  reset();
  failure = { code: "42703", message: "column generations.visibility does not exist" };
  assert.equal((await list()).status, 500);
});
