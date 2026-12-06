/* eslint-disable @typescript-eslint/no-require-imports */
// Popular chart keeps the server ranking, by likes (QA-06, 2026-12-06): node --test scripts/test-popular-chart.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

process.chdir(path.resolve(__dirname, ".."));
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.resolve(name.slice(2)) : name, ...args);
};
// The route under test talks to a fake service-role client: rpc handlers and saved_poses rows.
let rpcs = {};
let savedRows = [];
const client = {
  rpc: async (name, args) => (rpcs[name] ? rpcs[name](args) : { data: null, error: { code: "PGRST202", message: `no ${name}` } }),
  from: () => {
    const chain = { select: () => chain, in: () => chain, is: () => chain, neq: () => chain, eq: () => chain, not: () => chain,
      then: (resolve) => resolve({ data: savedRows, error: null }) };
    return chain;
  },
};
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "next/server") return { NextResponse: { json: (body, init) => ({ body, headers: init?.headers ?? {} }) }, NextRequest: class {} };
  if (name === "@/lib/supabase/server") return { RESULT_BUCKET: "results", serverSupabase: () => client, signedUrl: async (_b, p) => `https://signed.example/${p}`, signedUrls: async (_b, paths) => new Map(paths.filter(Boolean).map((p) => [p, `https://signed.example/${p}`])) };
  return load.call(this, name, ...args);
};
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } },
).outputText, filename);

const { chartNote, chartPhase, chartRows, chartStatus } = require("../components/home/popular-rows.ts");
const { rerank, savedPoseFigures } = require("../lib/feed/popular.ts");
const noResult = () => { throw new Error("no results in a pose chart"); };
const resultInfo = (result) => ({ key: "ignored", label: `결과 ${result.id}`, group: "공개 결과", href: `/workshop?from=${result.id}`, figures: [] });
const summary = (rows) => rows.map(({ key, rank, likes, change, delta }) => ({ key, rank, likes, change, delta }));
const savedEntry = (n, likes, rank, previousRank, name = `공개 자세 ${n}`) => {
  const id = `00000000-0000-4000-8000-00000000000${n}`;
  return { key: `saved:${id}`, likes, rank, previousRank, saved: { id, name, image: `https://img/thumb${n}`, figures: [] } };
};

// Ranked by likes (popular_by_likes, dense ranks: ties share a place, no gap after them).
// Only public saved poses can be liked, so the pose ranking holds saved:<id> keys only.
const poses = [
  savedEntry(1, 9, 1, 3, "내 공개 자세"),
  savedEntry(2, 9, 1, 1),
  savedEntry(3, 5, 2, null),
  savedEntry(4, 4, 3, 2),
  savedEntry(5, 2, 4, 12),
];
const id = (n) => `saved:00000000-0000-4000-8000-00000000000${n}`;

test("the chart takes no search input, so search, tags and clearing cannot change it", () => {
  assert.equal(chartRows.length, 3);
  const view = fs.readFileSync("components/home/home-view.tsx", "utf8");
  assert.match(view, /<PopularPoses \/>/);
  assert.match(view, /<CompositionFeed query=\{query\} \/>/);
  const chart = fs.readFileSync("components/home/popular-poses.tsx", "utf8");
  assert.match(chart, /export function PopularPoses\(\)/);
  assert.doesNotMatch(chart, /\bquery\s*[=?:,)]|\bwords\b/);
  const first = summary(chartRows(poses, "pose", noResult).rows);
  assert.deepEqual(summary(chartRows(poses, "pose", noResult).rows), first, "same response, same chart");
});

test("ranks, like counts and rise/fall come from the server, not from row positions", () => {
  const { rows, measured } = chartRows(poses, "pose", noResult);
  assert.equal(measured, 5);
  assert.deepEqual(summary(rows.slice(0, 5)), [
    { key: id(1), rank: 1, likes: 9, change: "up", delta: 2 },
    { key: id(2), rank: 1, likes: 9, change: "same", delta: 0 },
    { key: id(3), rank: 2, likes: 5, change: "new", delta: 0 },
    { key: id(4), rank: 3, likes: 4, change: "down", delta: 1 },
    { key: id(5), rank: 4, likes: 2, change: "new", delta: 0 },
  ]);
  assert.ok(rows.slice(0, 5).every((row) => row.uses === null), "a likes ranking shows no use counts");
});

test("the chart shows like counts (heart), not 이 구도로 만들기 counts", () => {
  const chart = fs.readFileSync("components/home/popular-poses.tsx", "utf8");
  assert.match(chart, /<Heart size=\{10\}/);
  assert.match(chart, /aria-label=\{`좋아요 \$\{row\.likes\}개`\}/);
  assert.doesNotMatch(chart, /회 사용/);
  // Before 0011 the server falls back to use counts; those rows still say N회.
  const fallback = chartRows([{ key: "preset:run", uses: 7, rank: 1, previousRank: null }], "pose", noResult).rows[0];
  assert.deepEqual([fallback.likes, fallback.uses], [null, 7]);
});

test("a public saved pose is a row with its name, thumbnail and workroom link", () => {
  const row = chartRows(poses, "pose", noResult).rows[0];
  assert.equal(row.label, "내 공개 자세");
  assert.equal(row.group, "공개 자세");
  assert.equal(row.image, "https://img/thumb1");
  assert.equal(row.href, "/workshop?saved=00000000-0000-4000-8000-000000000001");
  // Saved entries without API info (an old cached answer) are still not guessed at.
  const bare = chartRows([{ key: "saved:x", uses: 1, rank: 1, previousRank: null }], "pose", noResult);
  assert.equal(bare.measured, 0);
});

test("the API re-ranks after dropping private or deleted items: dense, ties kept, no gaps", () => {
  // A pose made private since the SQL ran held place 2; the API dropped it.
  const left = [
    savedEntry(1, 9, 1, 1),
    savedEntry(3, 6, 3, null),
    savedEntry(4, 6, 3, 2),
    { ...savedEntry(5, 2, 4, null), saved: { id: "5", name: "b", image: null, figures: [] } },
  ];
  const ranked = rerank(left);
  assert.deepEqual(ranked.map((entry) => entry.rank), [1, 2, 2, 3]);
  assert.equal(ranked[3].saved.name, "b", "extra fields are kept");
  // Nothing dropped: same ranks as SQL dense_rank().
  assert.deepEqual(rerank(poses).map((entry) => entry.rank), [1, 1, 2, 3, 4]);
  // The fallback (use counts) is ranked the same way.
  assert.deepEqual(rerank([{ key: "preset:a", uses: 5, rank: 1, previousRank: null }, { key: "preset:b", uses: 5, rank: 1, previousRank: null }, { key: "preset:c", uses: 1, rank: 3, previousRank: null }]).map((entry) => entry.rank), [1, 1, 2]);
  const rows = chartRows(ranked, "pose", noResult).rows.filter((row) => row.rank !== null);
  assert.deepEqual(rows.map((row) => row.rank), [1, 2, 2, 3]);
});

test("saved pose silhouettes come from the saved data only (no characters)", () => {
  assert.deepEqual(savedPoseFigures("camera", { camera: {} }), []);
  assert.deepEqual(savedPoseFigures("figure", { pose: "broken" }), []);
  assert.deepEqual(savedPoseFigures("scene", { figures: [{ id: "a", characterId: "secret" }] }), [], "figures without a rig pose are skipped");
  assert.deepEqual(savedPoseFigures("scene", null), []);
});

test("skeleton until the ranking answers; editorial picks only after an empty answer or an error", () => {
  const ranked = [savedEntry(1, 1, 1, null)];
  assert.equal(chartPhase(false, { status: "success", data: ranked }), "loading", "server HTML and hydration");
  assert.equal(chartPhase(true, { status: "pending" }), "loading");
  assert.equal(chartPhase(true, { status: "success", data: ranked }), "ranked");
  assert.equal(chartPhase(true, { status: "success", data: [] }), "fallback");
  assert.equal(chartPhase(true, { status: "error" }), "fallback");
  assert.equal(chartPhase(true, { status: "error", data: ranked }), "ranked", "a failed refetch keeps the last ranking");
  const chart = fs.readFileSync("components/home/popular-poses.tsx", "utf8");
  assert.match(chart, /phase === "loading" \? <ChartSkeleton \/>/);
  assert.match(chart, /aria-busy="true"/);
  assert.match(chart, /불러오는 중/);
  assert.match(chart, /chartRows\(phase === "ranked"/);
});

test("default poses come with the server state: nothing while loading, picks alone on error, ranked first when ready", () => {
  const ranked = [savedEntry(1, 3, 1, null), savedEntry(2, 1, 2, null)];
  const rows = (entries, kind, status) => chartRows(entries, kind, noResult, status);
  // loading: no editorial picks, even when entries are passed by mistake
  assert.deepEqual(rows([], "pose", "loading"), { rows: [], measured: 0 });
  assert.deepEqual(rows(ranked, "pose", "loading"), { rows: [], measured: 0 });
  // ready: ranked rows first, defaults only fill the rest (default status stays ready)
  const ready = rows(ranked, "pose", "ready");
  assert.deepEqual(ready, chartRows(ranked, "pose", noResult));
  assert.equal(ready.rows.length, 10);
  assert.deepEqual(ready.rows.slice(0, 2).map((row) => row.key), [id(1), id(2)]);
  assert.ok(ready.rows.slice(2).every((row) => row.rank === null && row.likes === null), "defaults never rank");
  // error: defaults alone, unnumbered by measure
  const failed = rows([], "pose", "error");
  assert.equal(failed.measured, 0);
  assert.equal(failed.rows.length, 10);
  assert.ok(failed.rows.every((row) => row.rank === null));
  assert.deepEqual(rows([], "result", "error").rows, [], "results have no defaults");
  // status from the query
  assert.equal(chartStatus(false, { status: "success", data: ranked }), "loading");
  assert.equal(chartStatus(true, { status: "pending" }), "loading");
  assert.equal(chartStatus(true, { status: "success", data: [] }), "ready");
  assert.equal(chartStatus(true, { status: "success", data: ranked }), "ready");
  assert.equal(chartStatus(true, { status: "error" }), "error");
  assert.equal(chartStatus(true, { status: "error", data: ranked }), "ready", "a failed refetch keeps the last ranking");
  // notes
  assert.equal(chartNote("loading", "pose", 0, 0), null);
  assert.match(chartNote("error", "pose", 0, 10), /불러오지 못해 기본 구도/);
  assert.match(chartNote("error", "result", 0, 0), /불러오지 못했어요/);
  assert.match(chartNote("ready", "pose", 0, 10), /기본 구도를 먼저/);
  assert.equal(chartNote("ready", "pose", 2, 10), null);
  assert.match(chartNote("ready", "result", 0, 0), /공개 결과가 없어요/);
  const chart = fs.readFileSync("components/home/popular-poses.tsx", "utf8");
  assert.match(chart, /status\);/);
});

test("ranking SQL counts likes on public saved poses and results only (bootstrap/0011)", () => {
  const sql = fs.readFileSync("supabase/bootstrap/0011_popular_public_only.sql", "utf8").toLowerCase();
  const body = sql.replace(/--.*$/gm, "");
  assert.match(body, /create or replace function public\.popular_by_likes\(p_window text, p_kind text\)/);
  assert.match(body, /returns table \(composition_key text, likes bigint, rank int, previous_rank int\)/);
  assert.match(body, /security definer set search_path = ''/);
  assert.match(body, /from public\.composition_likes k\s+join public\.saved_poses s/);
  assert.match(body, /from public\.generation_likes k\s+join public\.generations g/);
  assert.match(body, /s\.deleted_at is null and s\.visibility <> 'private'/);
  assert.match(body, /g\.visibility <> 'private' and g\.status = 'done' and g\.result_path is not null/);
  assert.doesNotMatch(body, /composition_uses/, "likes only; use counts no longer rank");
  // Same windows as before: 1 hour, since Seoul midnight, 7 days; the window before for ▲▼.
  assert.match(body, /when 'realtime' then interval '1 hour'/);
  assert.match(body, /date_trunc\('day', now\(\) at time zone 'asia\/seoul'\) at time zone 'asia\/seoul'/);
  assert.match(body, /else interval '7 days'/);
  assert.equal((body.match(/dense_rank\(\) over \(order by count\(\*\) desc\)/g) ?? []).length, 2);
  assert.match(body, /limit 10;/);
  assert.match(body, /revoke all on function public\.popular_by_likes\(text, text\) from public, anon, authenticated/);
  assert.match(body, /grant execute on function public\.popular_by_likes\(text, text\) to service_role/);
  // Additive: the deployed Worker still calls popular_compositions_by_kind.
  assert.doesNotMatch(body, /\b(delete from|drop |truncate|alter table)\b/);
  assert.doesNotMatch(body, /popular_compositions_by_kind/);
  const verify = fs.readFileSync("supabase/bootstrap/0011_popular_public_only_verify.sql", "utf8");
  assert.match(verify, /^-- Run after 0011[\s\S]*begin;[\s\S]*VERIFY_OK[\s\S]*rollback;\s*$/);
  for (const check of ["hidden saved pose counted", "like outside the hour counted", "like before Seoul midnight counted today", "rank gap", "private result counted", "likes lost while private", "grants wrong"]) {
    assert.ok(verify.includes(check), check);
  }
});

test("the API ranks by likes, and falls back to use counts only while 0011 is missing", async () => {
  const { GET } = require("../app/api/compositions/popular/route.ts");
  const request = (query) => ({ nextUrl: new URL(`https://app.example/api/compositions/popular?${query}`) });
  const pose = "00000000-0000-4000-8000-000000000001";
  const gone = "00000000-0000-4000-8000-000000000002";
  savedRows = [{ id: pose, name: "공개 자세", scope: "camera", data: {}, thumb_path: "u/t.webp" }];
  const calls = [];
  rpcs = {
    popular_by_likes: (args) => { calls.push(["likes", args]); return { data: [
      { composition_key: `saved:${gone}`, likes: "7", rank: 1, previous_rank: null },
      { composition_key: `saved:${pose}`, likes: "3", rank: 2, previous_rank: 1 },
    ], error: null }; },
    popular_compositions_by_kind: () => { throw new Error("must not fall back while popular_by_likes exists"); },
  };
  let res = await GET(request("window=today&kind=pose"));
  assert.deepEqual(calls, [["likes", { p_window: "today", p_kind: "pose" }]]);
  assert.deepEqual(res.body.items.map(({ key, likes, uses, rank, previousRank }) => ({ key, likes, uses, rank, previousRank })),
    [{ key: `saved:${pose}`, likes: 3, uses: undefined, rank: 1, previousRank: 1 }], "a pose made private since is dropped and the rest re-ranked");
  assert.equal(res.body.items[0].saved.name, "공개 자세");

  // 0011 not applied yet: the function is missing, the 0016 ranking answers.
  for (const code of ["PGRST202", "42883"]) {
    rpcs = {
      popular_by_likes: () => ({ data: null, error: { code, message: "missing" } }),
      popular_compositions_by_kind: () => ({ data: [{ composition_key: "preset:run", uses: 4, rank: 1, previous_rank: null }], error: null }),
    };
    res = await GET(request("window=week&kind=pose"));
    assert.deepEqual(res.body.items, [{ key: "preset:run", uses: 4, rank: 1, previousRank: null }], code);
  }
  // Any other error: an empty answer (the page shows the editorial picks), no fallback.
  rpcs = {
    popular_by_likes: () => ({ data: null, error: { code: "57014", message: "timeout" } }),
    popular_compositions_by_kind: () => { throw new Error("must not fall back on other errors"); },
  };
  const error = console.error;
  console.error = () => {};
  try { res = await GET(request("kind=result")); } finally { console.error = error; }
  assert.deepEqual(res.body.items, []);
});

test("editorial picks fill the rest unranked and never repeat a ranked pose", () => {
  const { rows } = chartRows(poses, "pose", noResult);
  assert.equal(rows.length, 10);
  const filler = rows.slice(5);
  assert.ok(filler.every((row) => row.rank === null && row.likes === null && row.uses === null && row.change === null), "presets and duos cannot be liked: unranked");
  assert.equal(new Set(rows.map((row) => row.key)).size, rows.length);
  assert.equal(filler[0].key, "duo:talk");
  // In the use-count fallback a ranked preset is not repeated as filler.
  const withPreset = chartRows([{ key: "preset:run", uses: 3, rank: 1, previousRank: null }], "pose", noResult).rows;
  assert.equal(withPreset.filter((row) => row.key === "preset:run").length, 1);
  const empty = chartRows([], "pose", noResult);
  assert.equal(empty.measured, 0);
  assert.equal(empty.rows.length, 10);
});

test("public results keep the server rank and key and get no editorial filler", () => {
  const results = [
    { key: "result:a", likes: 3, rank: 1, previousRank: 1, result: { id: "a", image: "https://img/a", figures: [], settings: {} } },
    { key: "result:c", likes: 1, rank: 2, previousRank: null, result: { id: "c", image: null, figures: [], settings: {} } },
  ];
  const { rows, measured } = chartRows(results, "result", resultInfo);
  assert.equal(measured, 2);
  assert.deepEqual(rows.map((row) => [row.key, row.rank, row.image]), [["result:a", 1, "https://img/a"], ["result:c", 2, null]]);
  assert.deepEqual(chartRows([], "result", resultInfo).rows, []);
});
