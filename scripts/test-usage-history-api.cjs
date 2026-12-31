/* eslint-disable @typescript-eslint/no-require-imports */
// Usage history merge: node --test scripts/test-usage-history-api.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);

let user = { id: "me" };
const tables = {};
const seen = [];
function from(table) {
  const q = { table, filters: [] };
  const chain = {
    select: () => chain,
    eq: (col, value) => { q.filters.push(["eq", col, value]); return chain; },
    lt: (col, value) => { q.filters.push(["lt", col, value]); return chain; },
    in: (col, values) => { q.filters.push(["in", col, values]); return chain; },
    order: () => chain,
    limit: (n) => { q.limit = n; return chain; },
    then: (resolve) => {
      seen.push(q);
      let rows = (tables[table] ?? []).filter((row) => q.filters.every(([op, col, value]) =>
        op === "eq" ? row[col] === value : op === "lt" ? row[col] < value : value.includes(row[col])));
      rows = [...rows].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
      resolve({ data: q.limit ? rows.slice(0, q.limit) : rows, error: null });
    },
  };
  return chain;
}
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/ui/friendly-error" || name === "@/lib/server/log") return require(require("node:path").join(__dirname, "..", `${name.slice(2)}.ts`));
  if (name === "@/lib/server/character-access") return { sharedCharacters: async (_sb, userId, ids) => (tables.shared ?? []).filter((c) => c.user === userId && ids.includes(c.id)) };
  if (name === "next/server") return { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/server/result-images") return {
    // g1 already has a list thumbnail; others only the original.
    resultImages: async (rows) => new Map(rows.filter((row) => row.status === "done" && row.result_path)
      .map((row) => [row.id, { url: `signed:${row.result_path}`, thumb: row.id === "g1" ? `thumb:${row.owner}/${row.id}` : null }])),
  };
  if (name === "@/lib/supabase/server") return { RESULT_BUCKET: "results", serverSupabase: () => ({ from }) };
  return load.call(this, name, ...args);
};
const { GET } = require("../app/api/usage/history/route.ts");
const req = (query = "") => ({ nextUrl: new URL(`http://localhost/api/usage/history${query}`) });
const at = (day) => new Date(Date.UTC(2026, 10, day)).toISOString();

test("requires login and a valid cursor", async () => {
  user = null;
  assert.equal((await GET(req())).status, 401);
  user = { id: "me" };
  assert.equal((await GET(req("?before=nope"))).status, 400);
});

test("merges generations and photo analyses by time, with cast, retry, thumbnail and credits", async () => {
  tables.generations = [
    { id: "g1", owner: "me", kind: "pose", status: "done", error_message: null, character_id: "c1", result_path: "r/1.png", created_at: at(20), style: "watercolor", aspect: "3:4" },
    { id: "g2", owner: "me", kind: "concept", status: "failed", error_message: "boom", character_id: "c2", result_path: null, created_at: at(18), style: null, aspect: null },
    { id: "other", owner: "you", kind: "pose", status: "done", character_id: "c1", result_path: "x", created_at: at(21) },
  ];
  tables.reference_pose_policy_events = [{ id: 7, owner: "me", created_at: at(19) }, { id: 8, owner: "you", created_at: at(22) }];
  tables.generation_characters = [{ generation_id: "g1", character_id: "c2", owner: "me", sort: 1 }, { generation_id: "g1", character_id: "c1", owner: "me", sort: 0 }];
  tables.generation_policy_events = [{ generation_id: "g1", owner: "me", event_kind: "quality_retry" }];
  tables.credit_ledger = [{ user_id: "me", ref: "g2", delta: -10 }, { user_id: "me", ref: "g2", delta: 10 }, { user_id: "me", ref: "g1", delta: -10 }];
  tables.characters = [{ id: "c1", owner: "me", name: "세라", deleted_at: null }, { id: "c2", owner: "me", name: "빛나리", deleted_at: null }];
  const { body } = await GET(req());
  assert.deepEqual(body.items.map((item) => item.type === "photo" ? `photo:${item.id}` : item.id), ["g1", "photo:7", "g2"]);
  const [g1, , g2] = body.items;
  assert.deepEqual(g1.characters, ["세라", "빛나리"]);
  assert.equal(g1.retry, true);
  assert.equal(g1.thumbUrl, "thumb:me/g1");
  assert.equal(g1.resultUrl, "signed:r/1.png");
  assert.equal(g1.credits, -10);
  assert.equal(g2.credits, 0, "charge and refund cancel out");
  assert.equal(g2.thumbUrl, null);
  assert.equal(g2.resultUrl, null, "no picture for an unfinished job");
  assert.equal(body.nextBefore, null);
});

test("pages with one cursor across both sources", async () => {
  tables.generations = Array.from({ length: 20 }, (_, i) => ({ id: `g${i}`, owner: "me", kind: "pose", status: "queued", character_id: "c1", created_at: new Date(Date.UTC(2026, 10, 1, 0, i * 2)).toISOString() }));
  tables.reference_pose_policy_events = Array.from({ length: 20 }, (_, i) => ({ id: i, owner: "me", created_at: new Date(Date.UTC(2026, 10, 1, 0, i * 2 + 1)).toISOString() }));
  tables.generation_characters = []; tables.generation_policy_events = []; tables.credit_ledger = [];
  const first = (await GET(req())).body;
  assert.equal(first.items.length, 30);
  const second = (await GET(req(`?before=${encodeURIComponent(first.nextBefore)}`))).body;
  assert.equal(second.items.length, 10);
  assert.equal(second.nextBefore, null);
  const all = [...first.items, ...second.items].map((item) => item.createdAt);
  assert.equal(new Set(all).size, 40, "no item lost or repeated");
});
