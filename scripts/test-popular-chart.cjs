/* eslint-disable @typescript-eslint/no-require-imports */
// QA-06 popular chart keeps the server ranking: node --test scripts/test-popular-chart.cjs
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
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } },
).outputText, filename);

const { chartPhase, chartRows } = require("../components/home/popular-rows.ts");
const { rerank, savedPoseFigures } = require("../lib/feed/popular.ts");
const noResult = () => { throw new Error("no results in a pose chart"); };
const resultInfo = (result) => ({ key: "ignored", label: `결과 ${result.id}`, group: "공개 결과", href: `/workshop?from=${result.id}`, figures: [] });
const summary = (rows) => rows.map(({ key, rank, uses, change, delta }) => ({ key, rank, uses, change, delta }));

// Ties share a rank (SQL rank()); the public saved pose at 3 comes with its info from the API.
const poses = [
  { key: "preset:run", uses: 9, rank: 1, previousRank: 3 },
  { key: "duo:hug", uses: 9, rank: 1, previousRank: 1 },
  { key: "saved:00000000-0000-4000-8000-000000000001", uses: 5, rank: 3, previousRank: null,
    saved: { id: "00000000-0000-4000-8000-000000000001", name: "내 공개 자세", image: "https://img/thumb", figures: [] } },
  { key: "preset:sit", uses: 4, rank: 4, previousRank: 2 },
  { key: "preset:wave", uses: 2, rank: 5, previousRank: 12 },
];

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

test("ranks, counts and rise/fall come from the server, not from row positions", () => {
  const { rows, measured } = chartRows(poses, "pose", noResult);
  assert.equal(measured, 5);
  assert.deepEqual(summary(rows.slice(0, 5)), [
    { key: "preset:run", rank: 1, uses: 9, change: "up", delta: 2 },
    { key: "duo:hug", rank: 1, uses: 9, change: "same", delta: 0 },
    { key: "saved:00000000-0000-4000-8000-000000000001", rank: 3, uses: 5, change: "new", delta: 0 },
    { key: "preset:sit", rank: 4, uses: 4, change: "down", delta: 2 },
    { key: "preset:wave", rank: 5, uses: 2, change: "new", delta: 0 },
  ]);
});

test("a public saved pose is a row with its name, thumbnail and workroom link", () => {
  const row = chartRows(poses, "pose", noResult).rows[2];
  assert.equal(row.label, "내 공개 자세");
  assert.equal(row.group, "공개 자세");
  assert.equal(row.image, "https://img/thumb");
  assert.equal(row.href, "/workshop?saved=00000000-0000-4000-8000-000000000001");
  // Saved entries without API info (an old cached answer) are still not guessed at.
  const bare = chartRows([{ key: "saved:x", uses: 1, rank: 1, previousRank: null }], "pose", noResult);
  assert.equal(bare.measured, 0);
});

test("the API re-ranks after dropping private or deleted items: ties kept, no gaps", () => {
  // SQL still on 0016 counted a private saved pose at 2; the API dropped it.
  const left = [
    { key: "preset:run", uses: 9, rank: 1, previousRank: 1 },
    { key: "preset:sit", uses: 6, rank: 3, previousRank: null },
    { key: "duo:hug", uses: 6, rank: 3, previousRank: 2 },
    { key: "saved:00000000-0000-4000-8000-000000000002", uses: 2, rank: 5, previousRank: null, saved: { id: "2", name: "b", image: null, figures: [] } },
  ];
  const ranked = rerank(left);
  assert.deepEqual(ranked.map((entry) => entry.rank), [1, 2, 2, 4]);
  assert.equal(ranked[3].saved.name, "b", "extra fields are kept");
  // Nothing dropped: same ranks as SQL rank().
  assert.deepEqual(rerank(poses.map((entry) => ({ ...entry, saved: undefined }))).map((entry) => entry.rank), [1, 1, 3, 4, 5]);
  const rows = chartRows(ranked, "pose", noResult).rows.filter((row) => row.rank !== null);
  assert.deepEqual(rows.map((row) => row.rank), [1, 2, 2, 4]);
});

test("saved pose silhouettes come from the saved data only (no characters)", () => {
  assert.deepEqual(savedPoseFigures("camera", { camera: {} }), []);
  assert.deepEqual(savedPoseFigures("figure", { pose: "broken" }), []);
  assert.deepEqual(savedPoseFigures("scene", { figures: [{ id: "a", characterId: "secret" }] }), [], "figures without a rig pose are skipped");
  assert.deepEqual(savedPoseFigures("scene", null), []);
});

test("skeleton until the ranking answers; editorial picks only after an empty answer or an error", () => {
  const ranked = [{ key: "preset:run", uses: 1, rank: 1, previousRank: null }];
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

test("ranking SQL counts only public saved poses and results (bootstrap/0011)", () => {
  const sql = fs.readFileSync("supabase/bootstrap/0011_popular_public_only.sql", "utf8").toLowerCase();
  assert.match(sql, /create or replace function public\.popular_compositions_by_kind\(p_window text, p_kind text\)/);
  assert.match(sql, /returns table \(composition_key text, uses bigint, rank int, previous_rank int\)/);
  assert.match(sql, /security definer set search_path = ''/);
  assert.match(sql, /s\.deleted_at is null and s\.visibility <> 'private'/);
  assert.match(sql, /g\.visibility <> 'private' and g\.status = 'done' and g\.result_path is not null/);
  // Both windows rank only visible keys, so ranks have no gaps.
  assert.equal((sql.match(/join visible v using \(composition_key\)/g) ?? []).length, 2);
  assert.match(sql, /revoke all on function public\.popular_compositions_by_kind\(text, text\) from public, anon, authenticated/);
  assert.doesNotMatch(sql, /\b(delete from|drop table|truncate)\b/);
  const verify = fs.readFileSync("supabase/bootstrap/0011_popular_public_only_verify.sql", "utf8");
  assert.match(verify, /^-- Run after 0011[\s\S]*begin;[\s\S]*VERIFY_OK[\s\S]*rollback;\s*$/);
});

test("editorial picks fill the rest unranked and never repeat a ranked pose", () => {
  const { rows } = chartRows(poses, "pose", noResult);
  assert.equal(rows.length, 10);
  const filler = rows.slice(5);
  assert.ok(filler.every((row) => row.rank === null && row.uses === null && row.change === null));
  assert.equal(new Set(rows.map((row) => row.key)).size, rows.length);
  assert.equal(filler[0].key, "duo:talk");
  assert.ok(!filler.some((row) => ["preset:run", "preset:sit", "preset:wave"].includes(row.key)));
  const empty = chartRows([], "pose", noResult);
  assert.equal(empty.measured, 0);
  assert.equal(empty.rows.length, 10);
});

test("public results keep the server rank and key and get no editorial filler", () => {
  const results = [
    { key: "result:a", uses: 3, rank: 1, previousRank: 1, result: { id: "a", image: "https://img/a", figures: [], settings: {} } },
    { key: "result:c", uses: 1, rank: 3, previousRank: null, result: { id: "c", image: null, figures: [], settings: {} } },
  ];
  const { rows, measured } = chartRows(results, "result", resultInfo);
  assert.equal(measured, 2);
  assert.deepEqual(rows.map((row) => [row.key, row.rank, row.image]), [["result:a", 1, "https://img/a"], ["result:c", 3, null]]);
  assert.deepEqual(chartRows([], "result", resultInfo).rows, []);
});
