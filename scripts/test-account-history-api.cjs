/* eslint-disable @typescript-eslint/no-require-imports */
// My page history APIs: node --test scripts/test-account-history-api.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);

let user = { id: "me" };
let rows = [];
const calls = [];
const builder = (table) => {
  const q = { table, filters: [] };
  const chain = {
    select: (cols) => { q.cols = cols; return chain; },
    eq: (col, value) => { q.filters.push(["eq", col, value]); return chain; },
    lt: (col, value) => { q.filters.push(["lt", col, value]); return chain; },
    order: () => chain,
    limit: (n) => { q.limit = n; return chain; },
    then: (resolve) => { calls.push(q); resolve({ data: rows.slice(0, q.limit), error: null }); },
  };
  return chain;
};
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/ui/friendly-error" || name === "@/lib/server/log") return require(require("node:path").join(__dirname, "..", `${name.slice(2)}.ts`));
  if (name === "next/server") return { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return { serverSupabase: () => ({ from: builder }) };
  return load.call(this, name, ...args);
};
const ledger = require("../app/api/wallet/ledger/route.ts");
const payments = require("../app/api/payments/history/route.ts");
const req = (query = "") => ({ nextUrl: new URL(`http://localhost/api/wallet/ledger${query}`) });

test("both require login", async () => {
  user = null;
  assert.equal((await ledger.GET(req())).status, 401);
  assert.equal((await payments.GET()).status, 401);
  user = { id: "me" };
});

test("ledger reads only the user's rows and pages with a cursor", async () => {
  calls.length = 0;
  rows = Array.from({ length: 31 }, (_, i) => ({ id: String(i), delta: -1, reason: "generation", ref: null, created_at: new Date(Date.UTC(2026, 10, 30 - i)).toISOString() }));
  const first = await ledger.GET(req());
  assert.equal(first.body.items.length, 30);
  assert.equal(first.body.nextBefore, rows[29].created_at);
  assert.deepEqual(calls[0].filters, [["eq", "user_id", "me"]]);
  await ledger.GET(req(`?before=${encodeURIComponent(rows[29].created_at)}`));
  assert.deepEqual(calls[1].filters, [["eq", "user_id", "me"], ["lt", "created_at", rows[29].created_at]]);
  assert.equal((await ledger.GET(req("?before=not-a-date"))).status, 400);
});

test("payment history never exposes payment keys", async () => {
  calls.length = 0;
  rows = [];
  await payments.GET();
  assert.deepEqual(calls[0].filters, [["eq", "user_id", "me"]]);
  assert.doesNotMatch(calls[0].cols, /payment_key|fail_code/);
});
