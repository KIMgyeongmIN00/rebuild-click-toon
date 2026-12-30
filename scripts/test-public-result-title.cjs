/* eslint-disable @typescript-eslint/no-require-imports */
// The owner's result title in public answers (feed, detail, popular chart, profile cards):
// title when set, automatic name when not, private titles never read, 0018-less DB falls back.
// node --test scripts/test-public-result-title.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

process.chdir(path.resolve(__dirname, ".."));
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const PRIVATE = "00000000-0000-4000-8000-00000000000c";
let rows = [];
let missingColumn = false;
let queries = [];
const client = {
  from: () => {
    const filters = [];
    const chain = {
      select: (columns) => { chain.columns = columns; return chain; },
      in: (col, values) => { filters.push((row) => values.includes(row[col])); return chain; },
      neq: (col, value) => { filters.push((row) => row[col] !== value); return chain; },
      eq: (col, value) => { filters.push((row) => row[col] === value); return chain; },
      then: (resolve) => {
        queries.push(chain.columns);
        if (missingColumn) return resolve({ data: null, error: { code: "42703", message: "column generations.title does not exist" } });
        resolve({ data: rows.filter((row) => filters.every((keep) => keep(row))).map(({ id, title }) => ({ id, title })), error: null });
      },
    };
    return chain;
  },
};
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/supabase/server") return { serverSupabase: () => client };
  if (name === "@/lib/server/creators") return { authorsFor: async () => new Map() };
  return load.call(this, name, ...args);
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request.startsWith("@/")) request = path.join(process.cwd(), request.slice(2));
  return resolve.call(this, request, ...rest);
};

const { publicTitles, toResultItem } = require("../lib/server/feed.ts");
const { workTitle, toCreatorWork } = require("../lib/feed/creator.ts");

const reset = () => {
  missingColumn = false;
  queries = [];
  rows = [
    { id: A, title: "  첫 장면  ", visibility: "composition", status: "done" },
    { id: B, title: null, visibility: "with_image", status: "done" },
    { id: PRIVATE, title: "나만 아는 제목", visibility: "private", status: "done" },
  ];
};
const row = (id, title) => ({ id, owner: "owner-secret", pose: { style: "color_webtoon", figures: [] }, result_path: "x.png", visibility: "composition", created_at: "2026-12-09T00:00:00Z", title });
const counts = { uses: 0, likes: 0, liked: false, mine: false };

test("one batched read gives trimmed titles of public results only", async () => {
  reset();
  const titles = await publicTitles([A, B, PRIVATE, A, "not-an-id"]);
  assert.deepEqual([...titles], [[A, "첫 장면"]], "no title for an untitled or private result");
  assert.equal(queries.length, 1, "no N+1");
  assert.equal(queries[0], "id,title");
  assert.equal((await publicTitles([])).size, 0);
  assert.equal(queries.length, 1, "nothing to ask, nothing asked");
});

test("a private result's title never reaches a public item", async () => {
  reset();
  const titles = await publicTitles([PRIVATE]);
  const item = await toResultItem(row(PRIVATE, titles.get(PRIVATE)), counts);
  assert.equal(item.title, null);
  assert.ok(!JSON.stringify(item).includes("나만 아는 제목"));
  const work = toCreatorWork(item);
  assert.ok(!JSON.stringify(work).includes("나만 아는 제목"));
});

test("title when there is one, the automatic name when not", async () => {
  reset();
  const titles = await publicTitles([A, B]);
  const named = await toResultItem(row(A, titles.get(A)), counts);
  const plain = await toResultItem(row(B, titles.get(B)), counts);
  assert.equal(named.title, "첫 장면");
  assert.equal(plain.title, null);
  assert.equal(toCreatorWork(named).title, "첫 장면");
  assert.match(toCreatorWork(plain).title, /· 한 장면$/);
  assert.equal(workTitle("color_webtoon", 2, "  "), workTitle("color_webtoon", 2), "blank title is no title");
  assert.match(workTitle(null, 2, null), /^클릭툰 · 2인 장면$/);
  // The card, detail and chart all go through the same name.
  const detail = fs.readFileSync("components/home/feed-detail.tsx", "utf8");
  assert.match(detail, /resultTitle = \(t: Translate, settings: ResultSettings, figureCount: number, title\?: string \| null\) =>\s+title\?\.trim\(\) \|\| t\(workTitle\(/);
  assert.match(detail, /resultTitle\(t, item\.settings, item\.figures\.length, item\.title\)/);
  assert.match(fs.readFileSync("components/home/composition-feed.tsx", "utf8"), /resultTitle\(t, item\.settings, item\.figures\.length, item\.title\)[\s\S]*search: \[title,/);
  assert.match(fs.readFileSync("components/home/popular-poses.tsx", "utf8"), /resultTitle\(t, result\.settings, result\.figures\.length, result\.title\)/);
});

test("before 0018 (no title column) the lookup is empty and the feed keeps working", async () => {
  reset();
  missingColumn = true;
  const logged = [];
  const error = console.error;
  console.error = (...args) => logged.push(args);
  try {
    assert.equal((await publicTitles([A, B])).size, 0);
  } finally { console.error = error; }
  assert.deepEqual(logged, [], "a missing column is expected, not logged as a failure");
  const item = await toResultItem(row(A, undefined), counts);
  assert.equal(item.title, null);
});

test("the answers and screens render the title as text and send no new owner field", () => {
  const feed = fs.readFileSync("app/api/feed/route.ts", "utf8");
  assert.match(fs.readFileSync("lib/server/feed-page.ts", "utf8"), /publicTitles\(rows\.filter/);
  assert.match(feed, /no-store/);
  assert.match(fs.readFileSync("app/api/compositions/popular/route.ts", "utf8"), /publicTitles\(\[\.\.\.byId\.keys\(\)\]\)/);
  for (const file of ["components/home/feed-detail.tsx", "components/home/composition-feed.tsx", "components/home/popular-poses.tsx", "components/profile/creator-works.tsx"]) {
    if (fs.existsSync(file)) assert.doesNotMatch(fs.readFileSync(file, "utf8"), /dangerouslySetInnerHTML/, file);
  }
  const gallery = fs.readFileSync("app/(app)/gallery/page.tsx", "utf8");
  assert.match(gallery, /onTitleSaved=\{\(title\) => \{ patchItem\(zoom\.id, \{ title \}\); invalidatePublicTitles\(client\); \}\}/);
  const queries = fs.readFileSync("lib/data/queries.ts", "utf8");
  for (const key of ['\\["feed"\\]', '\\["compositions", "popular"\\]', '\\["creators"\\]']) assert.match(queries, new RegExp(`invalidateQueries\\(\\{ queryKey: ${key} \\}\\)`));
});
