/* eslint-disable @typescript-eslint/no-require-imports */
// Account deletion removes the member's pictures: node --test scripts/test-account-delete.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);

const ME = "user-1";
let tables;
let files;
let failTable = null;
let deletedUser = null;

function from(table) {
  const filters = [];
  let range = null;
  const chain = {
    select: () => chain,
    eq: (col, value) => { filters.push((row) => row[col] === value); return chain; },
    order: () => chain,
    range: (start, end) => { range = [start, end]; return chain; },
    then: (resolve) => {
      if (failTable === table) return resolve({ data: null, error: { message: "down" } });
      const hits = (tables[table] ?? []).filter((row) => filters.every((keep) => keep(row)));
      resolve({ data: range ? hits.slice(range[0], range[1] + 1) : hits, error: null });
    },
  };
  return chain;
}
const storage = {
  from: (bucket) => ({
    list: async (folder) => ({ data: [...files].filter((key) => key.startsWith(`${bucket}:${folder}/`)).map((key) => ({ id: key, name: key.split("/").pop() })), error: null }),
    remove: async (paths) => { for (const path of paths) files.delete(`${bucket}:${path}`); return { data: [], error: null }; },
  }),
};
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "next/server") return { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => ({ id: ME }) };
  if (name === "@/lib/supabase/server") return {
    REF_BUCKET: "refs", RESULT_BUCKET: "results",
    serverSupabase: () => ({
      from, storage,
      rpc: async () => ({ data: null, error: null }),
      auth: { admin: { deleteUser: async (id) => { deletedUser = id; return { error: null }; } } },
    }),
  };
  return load.call(this, name, ...args);
};
const { POST } = require("../app/api/account/delete/route.ts");
const req = () => ({ json: async () => ({ confirm: "탈퇴" }) });

function seed() {
  deletedUser = null;
  failTable = null;
  tables = {
    characters: [{ owner: ME, ref_path: "char-a/ref.png" }],
    character_assets: [],
    generations: [
      { owner: ME, result_path: "char-a/r1.png", render_path: "char-a/p1.png" },
      { owner: ME, result_path: null, render_path: "char-a/p2.png" },
      { owner: "other", result_path: "char-b/r9.png", render_path: "char-b/p9.png" },
    ],
  };
  files = new Set([
    "results:char-a/r1.png", "renders:char-a/p1.png", "renders:char-a/p2.png",
    "results:user-1/x.thumb.webp", "refs:char-a/ref.png",
    "results:char-b/r9.png", "renders:char-b/p9.png",
  ]);
}

test("deleting the account removes result originals and pose renders stored by character", async () => {
  seed();
  const res = await POST(req());
  assert.equal(res.status, 200);
  assert.equal(deletedUser, ME);
  assert.deepEqual([...files].sort(), ["renders:char-b/p9.png", "results:char-b/r9.png"], "only another member's files remain");
});

test("pages through more generations than one read returns", async () => {
  seed();
  tables.generations = Array.from({ length: 2500 }, (_, i) => ({ owner: ME, result_path: `char-a/r${i}.png`, render_path: null }));
  files = new Set(tables.generations.map((row) => `results:${row.result_path}`));
  assert.equal((await POST(req())).status, 200);
  assert.equal(files.size, 0);
});

test("a failed generations read stops before the account is deleted", async () => {
  seed();
  failTable = "generations";
  const res = await POST(req());
  assert.equal(res.status, 500);
  assert.equal(deletedUser, null);
  assert.ok(files.has("results:char-a/r1.png"));
});
