/* eslint-disable @typescript-eslint/no-require-imports */
// Which compositions the home asks use counts for: node --test scripts/test-feed-count-keys.cjs
// Shared cards already carry `uses` from /api/feed, so only the operator examples (and shared
// items of an older answer without `uses`) are asked for. The real query and route are wired
// together in memory; nothing leaves the process.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const root = path.join(__dirname, "..");
const load = (file, modules = {}) => {
  const out = {};
  const js = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("exports", "require", js)(out, (name) => modules[name] ?? {});
  return out;
};
const { countKeys, sharedUseKey } = load("lib/feed/count-keys.ts");
const { EXAMPLE_PICTURES } = load("lib/home/example-feed.ts");
const { compositionCountsQuery } = load("lib/data/queries.ts", { "@tanstack/react-query": require("@tanstack/react-query") });
const feedSource = fs.readFileSync(path.join(root, "components/home/composition-feed.tsx"), "utf8");

const EXAMPLE_KEYS = EXAMPLE_PICTURES.map((picture) => picture.key);
const uuid = (index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
/** Results and saved poses mixed, with zero and positive counts like the real feed. */
const shared = (total) => Array.from({ length: total }, (_, index) => ({ kind: index % 3 === 2 ? "pose" : "result", id: uuid(index), uses: (index * 7) % 13 }));

/** The real counts route over an in-memory table; records what the browser sent and what the database was asked. */
function wire(rows = []) {
  const seen = { paths: [], selected: [] };
  const db = { from: () => db, select: () => db, in: (_column, keys) => { seen.selected.push(keys); return db; }, gt: () => db, limit: () => ({ data: rows.map((key) => ({ composition_key: key })) }) };
  const { GET } = load("app/api/compositions/counts/route.ts", {
    "next/server": { NextResponse: { json: (body) => body } },
    "@/lib/server/composition-counts": load("lib/server/composition-counts.ts", {
      "@/lib/supabase/server": { serverSupabase: () => db },
      "@/lib/server/log": { logFailure: () => {} },
    }),
  });
  const fetchCounts = async (keys) => {
    const previous = global.fetch;
    global.fetch = async (url) => { seen.paths.push(url); return { ok: true, json: async () => GET({ nextUrl: new URL(url, "http://localhost") }) }; };
    try { return await compositionCountsQuery(keys).queryFn(); } finally { global.fetch = previous; }
  };
  return { seen, fetchCounts };
}

test("a shared card's key matches what composition_uses records", () => {
  assert.equal(sharedUseKey({ kind: "result", id: uuid(1) }), `result:${uuid(1)}`);
  assert.equal(sharedUseKey({ kind: "pose", id: uuid(2) }), `saved:${uuid(2)}`);
});

test("example keys are asked once each, in their first order", () => {
  assert.equal(EXAMPLE_KEYS.length, 17);
  const keys = countKeys(EXAMPLE_KEYS, []);
  assert.equal(keys.length, 15);
  assert.deepEqual(keys, [...new Set(EXAMPLE_KEYS)]);
});

test("shared results and poses that carry uses (zero or positive) add no key", () => {
  const items = shared(60);
  assert.ok(items.some((item) => item.uses === 0) && items.some((item) => item.uses > 0));
  assert.ok(items.some((item) => item.kind === "pose") && items.some((item) => item.kind === "result"));
  assert.deepEqual(countKeys(EXAMPLE_KEYS, items), countKeys(EXAMPLE_KEYS, []));
});

test("only shared items without a usable count are asked for (older answers)", () => {
  const items = [
    { kind: "result", id: uuid(1), uses: 4 },
    { kind: "result", id: uuid(2) },
    { kind: "pose", id: uuid(3), uses: null },
    { kind: "pose", id: uuid(4), uses: 0 },
    { kind: "result", id: uuid(5), uses: Number.NaN },
  ];
  assert.deepEqual(countKeys(["duo:talk"], items), ["duo:talk", `result:${uuid(2)}`, `saved:${uuid(3)}`, `result:${uuid(5)}`]);
});

test("the request stays the same size while the feed grows 0 → 24 → 48 → 60", async () => {
  const sizes = [];
  for (const total of [0, 24, 48, 60]) {
    const { seen, fetchCounts } = wire();
    const keys = countKeys(EXAMPLE_KEYS, shared(total));
    const counts = await fetchCounts(keys);
    sizes.push({ total, keys: keys.length, queryKey: JSON.stringify(compositionCountsQuery(keys).queryKey), pathBytes: Buffer.byteLength(seen.paths[0]), dbKeys: seen.selected[0].length, jsonBytes: Buffer.byteLength(JSON.stringify({ counts })) });
  }
  for (const size of sizes) {
    assert.deepEqual({ ...size, total: 0, queryKey: sizes[0].queryKey }, sizes[0], `same request at ${size.total} shared items`);
  }
  // The 0-item baseline of docs/rebuild/common/2026-12-16-performance-research.md.
  assert.deepEqual({ keys: sizes[0].keys, pathBytes: sizes[0].pathBytes, dbKeys: sizes[0].dbKeys, jsonBytes: sizes[0].jsonBytes }, { keys: 15, pathBytes: 282, dbKeys: 15, jsonBytes: 267 });
});

test("no example key falls outside the route's 50-key limit at 60 shared items", async () => {
  const { seen, fetchCounts } = wire(["duo:talk", "duo:talk", "preset:squat"]);
  const counts = await fetchCounts(countKeys(EXAMPLE_KEYS, shared(60)));
  assert.deepEqual(seen.selected[0].slice().sort(), [...new Set(EXAMPLE_KEYS)].sort());
  assert.equal(counts["duo:talk"], 2);
  assert.equal(counts["preset:squat"], 1);
  assert.equal(counts["preset:run"], 0);
  assert.equal(Object.keys(counts).length, 15);
});

test("the feed asks through countKeys and keeps the shown number and the suggestion query", () => {
  assert.match(feedSource, /const keys = countKeys\(EXAMPLE_USE_KEYS, sharedItems\);/);
  assert.match(feedSource, /useQuery\(compositionCountsQuery\(keys\)\)\.data \?\? first\?\.counts \?\? \{\}/);
  // A shared card shows the feed's own number; the count answer is the fallback.
  assert.match(feedSource, /const uses = \(card: Card\) => card\.shared\?\.uses \?\? counts\[card\.useKey\] \?\? 0;/);
  assert.match(feedSource, /card\.shared\?\.uses \?\? presetCounts\.data\?\.\[card\.useKey\] \?\? counts\[card\.useKey\] \?\? 0/);
  // Examples are still ordered by their own counts, and a search with no result still asks for the default compositions.
  assert.match(feedSource, /\(exampleCounts\[b\.useKey\] \?\? 0\) - \(exampleCounts\[a\.useKey\] \?\? 0\)/);
  assert.match(feedSource, /compositionCountsQuery\(suggesting \? PRESET_KEYS : \[\]\)/);
  // Card keys come from the same function the count keys do.
  assert.equal((feedSource.match(/useKey: sharedUseKey\(item\)/g) ?? []).length, 2);
  assert.doesNotMatch(feedSource, /useKey: `(result|saved):/);
});
