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

const { chartRows } = require("../components/home/popular-rows.ts");
const noResult = () => { throw new Error("no results in a pose chart"); };
const resultInfo = (result) => ({ key: "ignored", label: `결과 ${result.id}`, group: "공개 결과", href: `/workshop?from=${result.id}`, figures: [] });
const summary = (rows) => rows.map(({ key, rank, uses, change, delta }) => ({ key, rank, uses, change, delta }));

// Ties share a rank (SQL rank()), a saved pose the client cannot describe sits at 3.
const poses = [
  { key: "preset:run", uses: 9, rank: 1, previousRank: 3 },
  { key: "duo:hug", uses: 9, rank: 1, previousRank: 1 },
  { key: "saved:00000000-0000-0000-0000-000000000001", uses: 5, rank: 3, previousRank: null },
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
  assert.equal(measured, 4);
  assert.deepEqual(summary(rows.slice(0, 4)), [
    { key: "preset:run", rank: 1, uses: 9, change: "up", delta: 2 },
    { key: "duo:hug", rank: 1, uses: 9, change: "same", delta: 0 },
    { key: "preset:sit", rank: 4, uses: 4, change: "down", delta: 2 },
    { key: "preset:wave", rank: 5, uses: 2, change: "new", delta: 0 },
  ]);
  // The saved pose is not shown (no label on the client), and rank 3 is not reassigned.
  assert.ok(!rows.some((row) => row.key.startsWith("saved:")));
  assert.ok(!rows.some((row) => row.rank === 3));
});

test("editorial picks fill the rest unranked and never repeat a ranked pose", () => {
  const { rows } = chartRows(poses, "pose", noResult);
  assert.equal(rows.length, 10);
  const filler = rows.slice(4);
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
