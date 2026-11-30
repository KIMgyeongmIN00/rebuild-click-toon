/* eslint-disable @typescript-eslint/no-require-imports */
// Sitemap dates and /feed/{slug} 404s: node --test scripts/test-seo-sitemap-feed.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);

const root = path.join(__dirname, "..");
const rows = { generations: [], saved_poses: [] };
let failWith = null;
function from(table) {
  const filters = [];
  const chain = {
    select: () => chain,
    eq: (col, value) => { filters.push((row) => row[col] === value); return chain; },
    neq: (col, value) => { filters.push((row) => row[col] !== value); return chain; },
    is: (col, value) => { filters.push((row) => (row[col] ?? null) === value); return chain; },
    maybeSingle: async () => failWith
      ? { data: null, error: failWith }
      : { data: rows[table].find((row) => filters.every((keep) => keep(row))) ?? null, error: null },
  };
  return chain;
}
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/supabase/server") return { RESULT_BUCKET: "results", serverSupabase: () => ({ from }), signedUrl: async () => null };
  if (name === "@/lib/server/saved-poses") return { toEntry: async () => ({}), withoutCharacters: (entry) => entry };
  if (name === "@/types/pose") return { figureSchema: {}, poseStateSchema: { shape: {} } };
  if (name.startsWith("@/")) return require(path.join(root, `${name.slice(2)}.ts`));
  return load.call(this, name, ...args);
};
const { feedSlugExists } = require(path.join(root, "lib/server/feed.ts"));
const { PUBLIC_PAGES } = require(path.join(root, "lib/seo/site.ts"));
const sitemap = require(path.join(root, "app/sitemap.ts")).default;

const ID = "11111111-2222-3333-4444-555555555555";

test("every sitemap entry carries a real calendar date", () => {
  const entries = sitemap();
  assert.equal(entries.length, PUBLIC_PAGES.length);
  for (const entry of entries) {
    assert.match(String(entry.lastModified), /^\d{4}-\d{2}-\d{2}$/, entry.url);
    assert.ok(!Number.isNaN(Date.parse(entry.lastModified)), entry.url);
  }
});

test("feed slugs exist only when public", async () => {
  rows.generations = [{ id: ID, visibility: "private", status: "done" }];
  rows.saved_poses = [];
  assert.equal(await feedSlugExists(ID, []), false, "private result");
  rows.generations[0].visibility = "composition";
  assert.equal(await feedSlugExists(ID, []), true, "public result");
  rows.generations[0].status = "failed";
  assert.equal(await feedSlugExists(ID, []), false, "unfinished result");

  rows.generations = [];
  rows.saved_poses = [{ id: ID, visibility: "public", deleted_at: "2026-11-30" }];
  assert.equal(await feedSlugExists(ID, []), false, "deleted pose");
  rows.saved_poses[0].deleted_at = null;
  assert.equal(await feedSlugExists(ID, []), true, "public pose");
});

test("examples and malformed slugs are decided without the database", async () => {
  assert.equal(await feedSlugExists("ex-hug", ["hug"]), true);
  assert.equal(await feedSlugExists("ex-nope", ["hug"]), false);
  assert.equal(await feedSlugExists("not-a-uuid", []), false);
});

test("a lookup error lets the page try instead of a false 404", async () => {
  failWith = new Error("db down");
  assert.equal(await feedSlugExists(ID, []), true);
  failWith = null;
});
