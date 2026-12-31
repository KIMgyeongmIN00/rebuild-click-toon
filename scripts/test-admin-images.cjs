/* eslint-disable @typescript-eslint/no-require-imports */
// The administrator's list of every stored image: who may read it, what leaves the server, and paging.
// node --test scripts/test-admin-images.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
const { createImageStore } = require("./fake-image-store.cjs");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const root = path.join(__dirname, "..");
const ADMIN = { id: "boss", app_metadata: { role: "clicktoon_admin" } };
const OWNER = "10000000-0000-4000-8000-000000000001";
const id = (n) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let user, store, answers, asked;

/** Records the filters and answers with what the test set for the table. */
function query(table) {
  const calls = [];
  asked.push({ table, calls });
  const chain = new Proxy({}, { get: (_, name) => name === "then"
    ? (resolve) => resolve(answers[table] ?? { data: [], error: null, count: 0 })
    : (...args) => { calls.push([name, ...args]); return chain; } });
  return chain;
}
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return { RESULT_BUCKET: "results", serverSupabase: () => ({ from: (table) => store ? store.from(table) : query(table) }) };
  if (name === "@/lib/server/log") return { logFailure: () => {} };
  if (name === "@opennextjs/cloudflare") return { getCloudflareContext: () => store.cloudflare };
  if (name.startsWith("@/")) return load.call(this, path.join(root, name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};
const list = require("../app/api/admin/images/route.ts");
const one = require("../app/api/admin/images/[id]/route.ts");
const { storedImageFileName } = require("../lib/storage/stored-images.ts");

const get = (search = "") => list.GET(new Request(`https://fixture.invalid/api/admin/images${search}`));
const open = (imageId) => one.GET(new Request("https://fixture.invalid/"), { params: Promise.resolve({ id: imageId }) });
const row = (n, extra = {}) => ({ id: id(n), source_bucket: "refs", source_path: `character-${n}/front.png`, content_type: "image/png", byte_size: 10, verified_at: `2026-12-31T00:00:00.${String(999999 - n)}+00:00`, ...extra });
test.beforeEach(() => { user = ADMIN; store = null; answers = {}; asked = []; });

test("only an administrator reads the list or a picture; everyone else is told it does not exist", async () => {
  store = createImageStore();
  const { id: stored } = store.seed("refs", "character/front.png");
  for (const visitor of [null, { id: "m" }, { id: "m", user_metadata: { role: "clicktoon_admin" }, role: "clicktoon_admin" }]) {
    user = visitor;
    assert.equal((await get()).status, 404);
    assert.equal((await open(stored)).status, 404);
  }
  assert.deepEqual(store.r2Gets, []);
  assert.match(fs.readFileSync(path.join(root, "app/(app)/admin/images/page.tsx"), "utf8"), /if \(!isAdmin\(await getSessionUser\(\)\)\) notFound\(\);/);
});

test("an administrator opens any member's picture as it is stored, but not a deleted one", async () => {
  store = createImageStore();
  const kept = store.seed("refs", "character/front.png", new Uint8Array([7, 8, 9]));
  const gone = store.seed("renders", "x/y.png", new Uint8Array([1]), "image/png", { copy_state: "deleted" });
  const response = await open(kept.id);
  assert.equal(response.status, 200);
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [7, 8, 9]);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.equal((await open(gone.id)).status, 404);
  assert.equal((await open("../secret")).status, 404);
});

test("25 at a time, newest first; the cursor continues after the last one and the total comes once", async () => {
  answers.image_object_map = { data: Array.from({ length: 26 }, (_, n) => row(n + 1)), error: null, count: 60 };
  const first = await (await get()).json();
  assert.equal(first.items.length, 25);
  assert.equal(first.total, 60);
  assert.equal(first.next, `${row(25).verified_at}_${id(25)}`);
  assert.deepEqual(asked[0].calls.filter(([name]) => name === "eq"), [["eq", "copy_state", "verified"]]);

  asked = [];
  answers.image_object_map = { data: [row(26)], error: null, count: null };
  const second = await (await get(`?cursor=${encodeURIComponent(first.next)}`)).json();
  assert.deepEqual([second.items.length, second.next, second.total], [1, null, null]);
  const at = `"${row(25).verified_at}"`;
  assert.deepEqual(asked[0].calls.find(([name]) => name === "or"), ["or", `verified_at.lt.${at},and(verified_at.eq.${at},id.lt.${id(25)})`]);
});

test("a made-up cursor or kind is refused before the database is asked", async () => {
  for (const search of ["?kind=secret", "?cursor=1", `?cursor=${encodeURIComponent(`2026-12-31T00:00:00Z_${id(1)}),owner.eq.x`)}`]) {
    assert.equal((await get(search)).status, 400);
  }
  assert.deepEqual(asked, []);
  answers.image_object_map = { data: null, error: { message: "down" }, count: null };
  assert.equal((await get()).status, 503);
});

test("no owner or storage path leaves the server, and file names hold neither", async () => {
  answers.image_object_map = { data: [row(1, { source_bucket: "results", source_path: `${OWNER}/a.png` }), row(2, { source_bucket: "results", source_path: `${OWNER}/w.thumb.webp`, content_type: "image/webp" })], error: null, count: 2 };
  const { items } = await (await get()).json();
  for (const item of items) assert.deepEqual(Object.keys(item).sort(), ["id", "kind", "preview", "savedAt", "size", "type"]);
  assert.ok(!JSON.stringify(items).includes(OWNER));
  assert.deepEqual(items.map((item) => item.kind), ["results", "small"]);
  assert.equal(storedImageFileName({ ...items[0], savedAt: "2026-12-30T16:00:00Z" }), "clicktoon-results-20261231-000000000001.png");
});
