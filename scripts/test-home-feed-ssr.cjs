/* eslint-disable @typescript-eslint/no-require-imports */
// The home's first feed page inside the HTML of each visit: whose likes it holds, what happens when the
// database fails or hangs, and that nothing shares or reorders it. node --test scripts/test-home-feed-ssr.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const OWNER = "5b0f7a52-1c2d-4e3f-8a9b-0c1d2e3f4a5b";
const row = { kind: "result", id: "00000000-0000-4000-8000-000000000001", owner: OWNER, name: null, scope: "scene", data: { figures: [{ id: "f1", characterId: "char-secret" }] }, tags: [], visibility: "with_image", result_path: `${OWNER}/x.png`, created_at: "2026-12-20T00:00:00Z", uses_7d: 3, likes: 2 };
let feed = async () => ({ data: [row], error: null });
const VIEW = { sort: "latest", period: "week", genre: null };
const tables = [];
let user = null;
const chain = { select: () => chain, eq: () => chain, in: () => chain, neq: () => chain, gt: () => chain, limit: () => chain, then: (resolve) => resolve({ data: tables.at(-1) === "generation_likes" ? [{ generation_id: row.id }] : [], error: null }) };
const client = { from: (table) => { tables.push(table); return chain; }, rpc: async (name) => name === "feed_items_v2" ? feed() : { data: [], error: null } };
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return { serverSupabase: () => client };
  if (name === "@/lib/server/log") return { logFailure: () => {} };
  if (name.startsWith("@/")) return load.call(this, path.join(root, name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};
const { homeFeed } = require("../lib/server/home-feed.ts");

test("a visitor gets public data only: no owner, character, like or ownership", async () => {
  const first = await homeFeed(VIEW);
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].liked, false);
  assert.equal(first.items[0].mine, false);
  assert.ok(!tables.includes("generation_likes") && !tables.includes("composition_likes"));
  const text = JSON.stringify(first);
  assert.ok(!text.includes(OWNER) && !text.includes("char-secret"));
  assert.equal(Object.keys(first.counts).length, 15, "one count per example composition");
});

test("a database error or a hanging database gives null, so the browser loads the feed itself", async (t) => {
  feed = async () => ({ data: null, error: { message: "boom" } });
  assert.equal(await homeFeed(VIEW), null);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  feed = () => new Promise(() => {});
  const waiting = homeFeed(VIEW);
  t.mock.timers.tick(3_000);
  assert.equal(await waiting, null);
});

test("a member's own likes and works are marked in the first HTML, still without owner ids", async () => {
  feed = async () => ({ data: [row], error: null });
  user = { id: OWNER };
  const first = await homeFeed(VIEW);
  assert.equal(first.items[0].liked, true);
  assert.equal(first.items[0].mine, true);
  assert.ok(first.at > 0);
  assert.ok(!JSON.stringify(first).includes(OWNER));
  user = null;
});

test("the page is made per visit and never stored for others", () => {
  assert.match(read("app/(app)/page.tsx"), /export const dynamic = "force-dynamic";/);
  for (const file of ["app/(app)/page.tsx", "components/home/home-view.tsx", "lib/server/home-feed.ts", "lib/server/feed-page.ts"]) {
    assert.doesNotMatch(read(file), /unstable_cache|"use cache"|revalidate/);
  }
});

test("the ranking on screen is not read again while the page is open", () => {
  const source = read("components/home/composition-feed.tsx");
  assert.match(source, /seeded && view === initialView \? \{ staleTime: Infinity \}/);
  assert.match(source, /first\.at > \(takenAt\.get\(client\) \?\? 0\)/);
});

test("cards are in the first HTML when the database answers quickly; streaming is the slow path", () => {
  const view = read("components/home/home-view.tsx");
  assert.match(view, /first !== undefined \? <CompositionFeed key=\{feedViewPath\(view\)\} first=\{first\} view=\{view\} \/>/);
  assert.match(view, /<Suspense fallback=\{<FeedPlaceholder view=\{view\} \/>\}><LateFeed/);
  assert.ok(!fs.existsSync(path.join(root, "app/(app)/loading.tsx")), "a loading.tsx streams every visit");
});
