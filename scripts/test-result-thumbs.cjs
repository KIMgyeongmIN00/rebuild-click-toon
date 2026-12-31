/* eslint-disable @typescript-eslint/no-require-imports */
// Gallery paging and list thumbnails: node --test scripts/test-result-thumbs.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);

const user = { id: "me" };
const tables = { generations: [], characters: [] };
const { createImageStore } = require("./fake-image-store.cjs");
const store = createImageStore();
let mapQueries = 0;
function from(table) {
  const q = { filters: [] };
  const chain = {
    select: () => chain,
    eq: (col, value) => { q.filters.push(["eq", col, value]); return chain; },
    lt: (col, value) => { q.filters.push(["lt", col, value]); return chain; },
    in: (col, values) => { q.filters.push(["in", col, values]); return chain; },
    order: () => chain,
    limit: (n) => { q.limit = n; return chain; },
    then: (resolve) => {
      let rows = tables[table].filter((row) => q.filters.every(([op, col, value]) =>
        op === "eq" ? row[col] === value : op === "lt" ? row[col] < value : value.includes(row[col])));
      rows = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
      resolve({ data: q.limit ? rows.slice(0, q.limit) : rows, error: null });
    },
  };
  return chain;
}
// Links are opaque private-image ids from image_object_map (R2); no signing exists.
const server = {
  RESULT_BUCKET: "results",
  serverSupabase: () => ({ from: (table) => { if (table === "image_object_map") { mapQueries += 1; return store.from(); } return from(table); } }),
};
const root = path.join(__dirname, "..");
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/ui/friendly-error" || name === "@/lib/server/log" || name === "@/lib/generation/title") return require(require("node:path").join(__dirname, "..", `${name.slice(2)}.ts`));
  if (name === "next/server") return { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } };
  if (name === "@opennextjs/cloudflare") return { getCloudflareContext: () => store.cloudflare };
  if (name === "@/lib/server/character-access") return { sharedCharacters: async () => [] };
  if (name === "@/lib/server/work-genre") return { isMissingGenreColumn: () => false };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return server;
  if (name === "@/lib/storage/images") return require(path.join(root, "lib/storage/images.ts"));
  if (name === "@/lib/server/result-images") return require(path.join(root, "lib/server/result-images.ts"));
  return load.call(this, name, ...args);
};
const images = require(path.join(root, "lib/server/result-images.ts"));
const { GET } = require(path.join(root, "app/api/generations/route.ts"));
const req = (query = "") => ({ nextUrl: new URL(`http://localhost/api/generations${query}`) });

const at = (n) => new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString();

test("gallery pages by created_at and links each page with two bounded map lookups", async () => {
  tables.generations = Array.from({ length: 30 }, (_, i) => ({
    id: `g${i}`, owner: "me", character_id: "c1", provider: "openai", model: "m", status: "done",
    kind: "pose", result_path: `c1/${i}.png`, visibility: "private", extra_prompt: null, created_at: at(i),
  }));
  tables.generations.push({ ...tables.generations[0], id: "other", owner: "someone" });
  tables.generations.push({ ...tables.generations[29], id: "character", kind: "concept" });
  tables.characters = [{ id: "c1", owner: "me", name: "세라", deleted_at: null }];
  for (let i = 0; i < 30; i++) store.seed("results", `c1/${i}.png`);
  store.seed("results", "me/g2.thumb.webp", new Uint8Array([1]), "image/webp");
  mapQueries = 0;

  const first = (await GET(req())).body;
  assert.equal(first.items.length, 24);
  assert.equal(first.items[0].id, "g29", "newest first");
  assert.ok(first.nextBefore);
  assert.equal(mapQueries, 2 * 1, "originals and thumbnails, 24 paths each fit one bounded lookup apiece");
  assert.ok(!first.items.some((item) => "owner" in item || "result_path" in item), "storage paths stay on the server");

  const second = (await GET(req(`?before=${encodeURIComponent(first.nextBefore)}`))).body;
  assert.deepEqual(second.items.map((item) => item.id), ["g5", "g4", "g3", "g2", "g1", "g0"]);
  assert.equal(second.nextBefore, null);
  const g2 = second.items.find((item) => item.id === "g2");
  assert.equal(g2.thumb_url, `/api/private-images/${store.row("results", "me/g2.thumb.webp").id}`);
  assert.equal(second.items.find((item) => item.id === "g1").thumb_url, null, "no thumbnail yet");
  assert.equal(g2.result_url, `/api/private-images/${store.row("results", "c1/2.png").id}`);
  assert.equal(g2.character_name, "세라");
});

test("gallery rejects a bad cursor", async () => {
  assert.equal((await GET(req("?before=nope"))).status, 400);
});

test("thumbnails live in the owner's folder so account deletion removes them", () => {
  assert.equal(images.resultThumbPath("me", "g1"), "me/g1.thumb.webp");
});

test("only a small WebP is accepted as a thumbnail", () => {
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 "), Buffer.alloc(16)]);
  const url = (bytes, type = "image/webp") => `data:${type};base64,${bytes.toString("base64")}`;
  assert.ok(images.decodeResultThumb(url(webp)));
  assert.equal(images.decodeResultThumb(url(webp, "image/png")), null);
  assert.equal(images.decodeResultThumb(url(Buffer.concat([Buffer.from("\x89PNG"), Buffer.alloc(30)]))), null);
  assert.equal(images.decodeResultThumb(url(Buffer.concat([webp, Buffer.alloc(images.MAX_RESULT_THUMB_BYTES)]))), null);
  assert.equal(images.decodeResultThumb(42), null);
});
