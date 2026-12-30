/* eslint-disable @typescript-eslint/no-require-imports */
// Home feed infinite scroll: paging rules (pure), merge/dedupe, and /api/feed paging
// with no owner or character ids in the answer. node --test scripts/test-feed-pagination.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const OWNER = "5b0f7a52-1c2d-4e3f-8a9b-0c1d2e3f4a5b";
let rpcCalls = [];
let feedRows = [];
let feedError = null;
/** bootstrap/0034 applied: feed_items_v2 pages by itself. */
let filtersReady = true;
const chain = { select: () => chain, eq: () => chain, in: () => chain, is: () => chain, neq: () => chain, then: (resolve) => resolve({ data: [], error: null }) };
const client = {
  from: () => chain,
  rpc: async (name, args) => {
    rpcCalls.push({ name, args });
    if (name === "feed_items_v2") {
      if (!filtersReady) return { data: null, error: { code: "PGRST202", message: "missing" } };
      return feedError ? { data: null, error: feedError } : { data: feedRows.slice(args.p_offset, args.p_offset + args.p_limit), error: null };
    }
    if (name === "feed_items") return feedError ? { data: null, error: feedError } : { data: feedRows.slice(0, args.p_limit), error: null };
    if (name === "ensure_creator_profiles") return { data: [], error: null };
    return { data: null, error: { message: `no ${name}` } };
  },
};
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "next/server") {
    const json = (body, init) => ({ body, status: init?.status ?? 200, headers: init?.headers ?? {} });
    return { NextResponse: { json }, NextRequest: class {} };
  }
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => null };
  if (name === "@/lib/supabase/server") return { RESULT_BUCKET: "results", serverSupabase: () => client };
  if (name.startsWith("@/")) return load.call(this, path.join(__dirname, "..", name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};

const paging = require("../lib/feed/pagination.ts");
const { GET: feedRoute } = require("../app/api/feed/route.ts");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const time = (n) => new Date(Date.UTC(2026, 11, 6, 0, 0, 0) - n * 60000).toISOString();
const makeRows = (count) => Array.from({ length: count }, (_, n) => ({
  kind: "result", id: id(n), owner: OWNER, name: null, scope: "scene", data: { figures: [{ id: "f1", characterId: "char-secret" }] },
  tags: [], description: null, thumb_path: null, visibility: "public", result_generation_id: id(n), result_path: `${OWNER}/${id(n)}.png`,
  created_at: time(n), uses_7d: 0, likes: 0, score: 0,
}));
const feedCalls = () => rpcCalls.filter((call) => call.name.startsWith("feed_items"));
const get = (query) => feedRoute({ nextUrl: new URL(`https://app.example/api/feed?${query}`) });
const keys = (value, found = new Set()) => {
  if (Array.isArray(value)) value.forEach((entry) => keys(entry, found));
  else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) { found.add(key); keys(inner, found); }
  return found;
};

test("the view is read from the address, unknown values fall back, and the default needs no query", () => {
  const view = (query) => { const params = new URLSearchParams(query); return paging.parseFeedView((name) => params.get(name)); };
  assert.deepEqual(view(""), { sort: "latest", period: "week", genre: null });
  assert.deepEqual(view("sort=popular&period=month&genre=fantasy"), { sort: "popular", period: "month", genre: "fantasy" });
  assert.deepEqual(view("sort=rising&period=year&genre=%ED%8C%90"), { sort: "latest", period: "week", genre: null });
  assert.equal(paging.feedViewPath(view("")), "/");
  assert.equal(paging.feedViewPath(view("sort=popular&genre=sf")), "/?sort=popular&genre=sf");
  assert.equal(paging.feedViewPath(view("period=all")), "/", "a period matters only for popular");
});

test("genre ids carry the labels character creation offers; a character's pick becomes its work's genre", () => {
  const { GENRE_LABELS, genreOfCharacter } = require("../lib/feed/genres.ts");
  const { GENRES } = require("../lib/characters/creation.ts");
  assert.deepEqual(Object.values(GENRE_LABELS), GENRES.map((genre) => genre.label));
  assert.equal(genreOfCharacter({ creation: { genre: { picks: ["무협"], custom: [] } } }), "martial");
  for (const meta of [null, {}, { creation: { genre: { picks: [], custom: ["요리물"] } } }, { creation: { genre: { picks: ["요리물"] } } }]) assert.equal(genreOfCharacter(meta), null);
});

test("rankedOffset accepts only small whole numbers", () => {
  assert.equal(paging.rankedOffset("40"), 40);
  for (const bad of [null, "", "-1", "1.5", "abc", "200", "999", "0x10", "1e2"]) assert.equal(paging.rankedOffset(bad), 0, String(bad));
});

test("nextCursor: latest by time, popular by offset, both stop at the end", () => {
  assert.equal(paging.nextCursor("latest", 0, 20, "T"), "T");
  assert.equal(paging.nextCursor("latest", 0, 19, "T"), null);
  assert.equal(paging.nextCursor("popular", 0, 20, "T"), "20");
  assert.equal(paging.nextCursor("popular", 0, 10, "T"), null);
  assert.equal(paging.nextCursor("popular", 180, 20, "T"), null, "200 rows is the end");
  assert.equal(paging.nextCursor("popular", 40, 20, "T", 60), null);
});

test("feedPageQuery uses before for latest and offset for popular", () => {
  const view = { sort: "latest", period: "week", genre: null };
  assert.equal(paging.feedPageQuery(view, null), "");
  assert.equal(paging.feedPageQuery(view, "2026-12-06T00:00:00.123456+00:00"), "before=2026-12-06T00%3A00%3A00.123456%2B00%3A00");
  assert.equal(paging.feedPageQuery({ sort: "popular", period: "all", genre: "sf" }, "20"), "sort=popular&period=all&genre=sf&offset=20");
});

test("mergePages appends in order and drops repeated ids", () => {
  const merged = paging.mergePages([{ items: [{ id: "a" }, { id: "b" }] }, { items: [{ id: "b" }, { id: "c" }] }, { items: [] }]);
  assert.deepEqual(merged.map((item) => item.id), ["a", "b", "c"]);
});

test("/api/feed latest: full page gives a time cursor, short page ends the list", async () => {
  feedRows = makeRows(30); rpcCalls = [];
  const first = await get("sort=latest");
  assert.equal(first.status, 200);
  assert.equal(first.body.items.length, 20);
  assert.equal(first.body.filters, true);
  assert.equal(first.body.next, time(19));
  assert.equal(feedCalls()[0].args.p_limit, 20);
  assert.equal(feedCalls()[0].args.p_before, null);
  await get(`sort=latest&before=${encodeURIComponent(first.body.next)}`);
  assert.equal(feedCalls()[1].args.p_before, first.body.next);
  feedRows = makeRows(5);
  const last = await get("sort=latest");
  assert.equal(last.body.items.length, 5);
  assert.equal(last.body.next, null);
  const bad = await get("sort=latest&before=not-a-time");
  assert.equal(feedCalls().at(-1).args.p_before, null, "a bad cursor is ignored, never passed on");
  assert.equal(bad.status, 200);
});

test("/api/feed popular: period, genre and offset go to the database; pages do not overlap", async () => {
  feedRows = makeRows(50); rpcCalls = [];
  const first = await get("sort=popular&period=month&genre=romance");
  assert.deepEqual(feedCalls()[0].args, { p_sort: "popular", p_period: "month", p_genre: "romance", p_limit: 20, p_offset: 0, p_before: null });
  assert.equal(first.body.next, "20");
  const second = await get("sort=popular&offset=20");
  assert.equal(second.body.next, "40");
  const third = await get("sort=popular&offset=40");
  assert.equal(third.body.items.length, 10);
  assert.equal(third.body.next, null);
  assert.equal((await get("sort=popular&offset=-5")).body.items[0].id, id(0));
  const ids = [...first.body.items, ...second.body.items, ...third.body.items].map((item) => item.id);
  assert.equal(new Set(ids).size, 50);
});

test("/api/feed answer carries no owner or character ids and uses the public image route", async () => {
  feedRows = makeRows(20);
  const res = await get("sort=latest");
  const found = keys(res.body);
  for (const key of ["owner", "user_id", "userId", "character_id", "result_path", "thumb_path"]) assert.ok(!found.has(key), key);
  // The public figure shape keeps the field but it is always null.
  for (const item of res.body.items) for (const figure of item.figures) assert.equal(figure.characterId, null);
  const text = JSON.stringify(res.body);
  assert.ok(!text.includes(OWNER) && !text.includes("char-secret"));
  assert.match(res.body.items[0].image, /^\/api\/public-images\/result\//);
});

test("/api/feed database failure is an error status, not an empty last page", async () => {
  feedError = { message: "boom" };
  const res = await get("sort=latest");
  feedError = null;
  assert.equal(res.status, 502);
});

test("before 0034 the older ranking answers, without filters, and ends at 60", async () => {
  filtersReady = false; feedError = null; feedRows = makeRows(70); rpcCalls = [];
  const first = await get("sort=popular&genre=sf");
  assert.deepEqual(feedCalls().map((call) => call.name), ["feed_items_v2", "feed_items"]);
  assert.equal(first.body.filters, false);
  assert.equal(first.body.next, "20");
  const last = await get("sort=popular&offset=40");
  assert.deepEqual(feedCalls().map((call) => call.name).slice(2), ["feed_items"], "not asked again right away");
  assert.equal(last.body.items[0].id, id(40));
  assert.equal(last.body.next, null);
});
