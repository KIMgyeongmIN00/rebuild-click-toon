/* eslint-disable @typescript-eslint/no-require-imports */
// Real queue behaviour against the official QStash dev server: retry spacing, DLQ, failure callback,
// republish of unsent jobs and the one-minute schedule. The job routes and the bootstrap SQL are the
// real ones; only the paid image call and storage are stubs. Everything stays on 127.0.0.1.
//
//   QSTASH_DEV_BIN=<qstash binary> NODE_PATH=<folder with @electric-sql/pglite>/node_modules \
//     node scripts/e2e-qstash-local.cjs
//
// Takes about four minutes. Not part of `npm test`.
const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const Module = require("node:module");
const path = require("node:path");
const ts = require("typescript");
const { Client } = require("@upstash/qstash");
const { PGlite } = require("@electric-sql/pglite");
const { pgcrypto } = require("@electric-sql/pglite/contrib/pgcrypto");

const root = path.join(__dirname, "..");
const BIN = process.env.QSTASH_DEV_BIN;
if (!BIN) throw new Error("QSTASH_DEV_BIN must point to the QStash dev server binary");
const PORT = 8088, APP_PORT = 8090;
const APP = `http://127.0.0.1:${APP_PORT}`, QSTASH = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (label, check, ms) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) { const value = await check(); if (value) return value; }
  throw new Error(`timed out: ${label}`);
};

// ---- the real schema, in memory ---------------------------------------------------------------
let db;
async function openDatabase() {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}', created_at timestamptz default now());
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create schema storage; create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`);
  const dir = path.join(root, "supabase/bootstrap");
  // 0011-0021 are feed and search tables that generation delivery does not use.
  const needed = fs.readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.includes("_verify")
    && (Number(f.slice(0, 4)) <= 10 || ["0022", "0023"].includes(f.slice(0, 4)))).sort();
  for (const file of needed) await db.exec(fs.readFileSync(path.join(dir, file), "utf8"));
}
const rows = async (sql, values) => (await db.query(sql, values)).rows;
const one = async (sql, values) => (await rows(sql, values))[0];

/** The few supabase-js calls the job code makes. */
const client = {
  async rpc(name, params = {}) {
    try {
      const keys = Object.keys(params);
      const data = await rows(`select * from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`, keys.map((k) => params[k]));
      const columns = Object.keys(data[0] ?? {});
      return { data: columns.length === 1 && columns[0] === name ? data[0][name] : data, error: null };
    } catch (error) { return { data: null, error }; }
  },
  from(table) {
    const set = [], where = [], values = [];
    const bind = (value) => `$${values.push(value)}`;
    const run = async () => {
      try { return { data: await rows(`update public.${table} set ${set.join(", ")} where ${where.join(" and ")} returning *`, values), error: null }; }
      catch (error) { return { data: null, error }; }
    };
    const query = {
      update(patch) { for (const [k, v] of Object.entries(patch)) set.push(`${k} = ${bind(v)}`); return query; },
      eq(k, v) { where.push(`${k} = ${bind(v)}`); return query; },
      in(k, v) { where.push(`${k} = any(${bind(v)})`); return query; },
      select: () => query,
      then: (ok, bad) => run().then(ok, bad),
    };
    return query;
  },
};

// ---- the real job routes ----------------------------------------------------------------------
const paid = [], prepared = [], prepareFailures = new Map(), providerFailures = new Set(), objects = new Map();
const bytes = new Uint8Array([1, 2, 3]);
async function runGeneration(id, hooks) {
  prepared.push(id);
  if ((prepareFailures.get(id) ?? 0) > 0) { prepareFailures.set(id, prepareFailures.get(id) - 1); throw new Error("prepare failed"); }
  await hooks.beforeSubmit();
  paid.push(id);
  if (providerFailures.has(id)) throw new Error("provider failed");
  const resultPath = `results/${id}.png`;
  await hooks.beforeStore({ resultPath, model: "stub", prompt: "stub", bytes });
  objects.set(resultPath, bytes);
  await hooks.afterStore(resultPath);
  return { resultPath, model: "stub", prompt: "stub", audit: {} };
}
const mocks = {
  "@/lib/supabase/server": { serverSupabase: () => client, RESULT_BUCKET: "results" },
  "@/lib/generation/run": { runGeneration },
  "@/lib/generation/provider-audit": { recordProviderAudit: async () => {} },
  "@/lib/server/result-feedback": { recordGenerationRag: async () => {} },
  "@/lib/analytics/generation": { trackGenerationOutcome: async () => {} },
  "@/lib/storage/images": {
    readImage: async (_bucket, key) => objects.has(key) ? new Response(objects.get(key)) : new Response(null, { status: 404 }),
    removeImages: async () => ({ error: null }),
  },
  "@/lib/server/log": { logFailure: () => {} },
  "next/server": { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } },
};
require.extensions[".ts"] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, file);
const load = Module._load;
Module._load = function (name, ...args) {
  if (Object.hasOwn(mocks, name)) return mocks[name];
  return load.call(this, name.startsWith("@/") ? path.join(root, `${name.slice(2)}.ts`) : name, ...args);
};

const outage = new Map();   // generation id -> deliveries the "app" still refuses
const deliveries = [];      // every request that reached /run
const callbacks = [], scheduled = [];
function serve(routes) {
  return http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", async () => {
      const send = (status, value) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(value)); };
      const name = req.url.replace("/api/jobs/", "");
      if (name === "run") {
        const id = JSON.parse(body).generationId;
        const refused = (outage.get(id) ?? 0) > 0;
        deliveries.push({ id, at: Date.now(), retried: Number(req.headers["upstash-retried"] ?? 0), refused });
        if (refused) { outage.set(id, outage.get(id) - 1); return send(503, { error: "app is down" }); }
      }
      if (!routes[name]) return send(404, {});
      try {
        const result = await routes[name].POST({ text: async () => body, headers: new Headers(req.headers), nextUrl: { origin: APP } });
        if (name === "failed") callbacks.push({ body: JSON.parse(body), status: result.status, outcome: result.body.outcome });
        if (name === "publish") scheduled.push(result);
        send(result.status, result.body);
      } catch (error) { console.error(name, error); send(500, {}); }
    });
  }).listen(APP_PORT, "127.0.0.1");
}

// ---- helpers ----------------------------------------------------------------------------------
async function accept() {
  const owner = randomUUID(), character = randomUUID();
  await db.query("insert into auth.users(id) values ($1)", [owner]);
  await db.query("insert into public.characters(id, owner, name, ref_path) values ($1, $2, 'fixture', 'fixture')", [character, owner]);
  const { data, error } = await client.rpc("enqueue_generation_for_publish", {
    p_character_id: character, p_provider: "openai", p_pose: {}, p_render_path: "fixture", p_extra_prompt: null,
    p_idempotency_key: randomUUID(), p_owner: owner, p_kind: "pose",
  });
  if (error) throw error;
  return data;
}
const job = (id) => one("select g.status, g.error_message, o.status as outbox, o.attempts, o.publish_round, o.message_id, o.last_error, extract(epoch from o.publish_after - now())::float as wait from public.generations g join public.job_outbox o on o.generation_id = g.id where g.id = $1", [id]);
const ledger = async (id, reason) => Number((await one("select count(*) n from public.credit_ledger where ref = $1 and reason = $2", [id, reason])).n);
const status = (id, value, ms = 20_000) => until(`${id} ${value}`, async () => (await job(id)).status === value, ms);
const count = (list, id) => list.filter((entry) => (entry.id ?? entry) === id).length;
const gaps = (id) => { const at = deliveries.filter((d) => d.id === id).map((d) => d.at); return at.slice(1).map((t, i) => Math.round((t - at[i]) / 100) / 10); };
const near = (actual, expected) => { assert.equal(actual.length, expected.length, `gaps ${actual}`); actual.forEach((gap, i) => assert.ok(gap >= expected[i] - 1 && gap <= expected[i] + 6, `gap ${gap}, expected ${expected[i]}`)); };
const dueNow = (id) => db.query("update public.job_outbox set publish_after = now() where generation_id = $1", [id]);
const api = async (method, url) => {
  const response = await fetch(`${QSTASH}${url}`, { method, headers: { Authorization: `Bearer ${process.env.QSTASH_TOKEN}` } });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${url} ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
};

let failed = 0;
async function check(name, fn) {
  const started = Date.now();
  try { const note = await fn(); console.log(`PASS ${name}${note ? ` — ${note}` : ""} (${Math.round((Date.now() - started) / 1000)}s)`); }
  catch (error) { failed += 1; console.log(`FAIL ${name}: ${error.message}`); }
}

async function main() {
  await openDatabase();
  const queue = spawn(BIN, ["dev", "-port", String(PORT), "-log-port", String(PORT + 1)], { stdio: ["ignore", "pipe", "pipe"] });
  let banner = "";
  queue.stdout.on("data", (d) => { banner += d; }); queue.stderr.on("data", (d) => { banner += d; });
  process.on("exit", () => queue.kill());
  // The dev server prints fixed test credentials; they work only against itself.
  const value = (name) => banner.match(new RegExp(`${name}=["']?([^\\s"']+)`))?.[1];
  await until("QStash dev server", () => value("QSTASH_TOKEN") && value("QSTASH_NEXT_SIGNING_KEY"), 15_000);
  Object.assign(process.env, {
    APP_URL: APP, QSTASH_URL: QSTASH, QSTASH_TOKEN: value("QSTASH_TOKEN"),
    QSTASH_CURRENT_SIGNING_KEY: value("QSTASH_CURRENT_SIGNING_KEY"), QSTASH_NEXT_SIGNING_KEY: value("QSTASH_NEXT_SIGNING_KEY"),
    GENERATION_EXECUTION_LEASE: "true", GENERATION_OUTBOX_PUBLISH: "true",
  });
  const publisher = require("../lib/jobs/publish.ts");
  const server = serve({ run: require("../app/api/jobs/run/route.ts"), failed: require("../app/api/jobs/failed/route.ts"), publish: require("../app/api/jobs/publish/route.ts") });
  const publish = (id) => publisher.publishDueGenerations(APP, { generationId: id, limit: 1 });

  await check("an accepted job is delivered once and completes", async () => {
    const id = await accept();
    await publish(id); await status(id, "done");
    assert.equal(count(paid, id), 1);
    assert.equal((await fetch(`${APP}/api/jobs/run`, { method: "POST", body: JSON.stringify({ generationId: id }) })).status, 401, "unsigned");
  });

  await check("a publish during a queue outage waits longer each time and is sent after recovery", async () => {
    const id = await accept(), waits = [];
    process.env.QSTASH_URL = "http://127.0.0.1:9";
    try {
      for (let i = 0; i < 5; i += 1) { await dueNow(id); await publish(id); waits.push(Math.round((await job(id)).wait)); }
    } finally { process.env.QSTASH_URL = QSTASH; }
    near(waits, [30, 60, 120, 240, 480]);
    assert.equal((await job(id)).status, "queued"); assert.equal(await ledger(id, "refund"), 0);
    await dueNow(id); await publish(id); await status(id, "done");
    assert.equal(count(paid, id), 1);
    return `waits ${waits.join(", ")}s`;
  });

  await check("a queue that never recovers ends the job once and returns the credit", async () => {
    const id = await accept();
    process.env.QSTASH_URL = "http://127.0.0.1:9";
    try { for (let i = 0; i < 7; i += 1) { await dueNow(id); await publish(id); } } finally { process.env.QSTASH_URL = QSTASH; }
    assert.equal((await job(id)).status, "failed");
    assert.equal(count(paid, id), 0);
    assert.equal((await job(id)).attempts, 6);
    assert.deepEqual([await ledger(id, "generation"), await ledger(id, "refund")], [1, 1]);
  });

  await Promise.all([
    check("a provider failure after the paid request is not delivered again", async () => {
      const id = await accept(); providerFailures.add(id);
      await publish(id); await status(id, "failed"); await sleep(15_000);
      assert.equal(count(deliveries, id), 1); assert.equal(count(paid, id), 1);
      assert.deepEqual([await ledger(id, "generation"), await ledger(id, "refund")], [1, 1]);
    }),
    check("a failure before the paid request is run once more, then completes", async () => {
      const id = await accept(); prepareFailures.set(id, 1);
      await publish(id); await status(id, "done", 30_000);
      near(gaps(id), [10]); assert.equal(count(prepared, id), 2); assert.equal(count(paid, id), 1);
    }),
    check("a short app outage is covered by the queue's own retries", async () => {
      const id = await accept(); outage.set(id, 2);
      await publish(id); await status(id, "done", 60_000);
      near(gaps(id), [10, 30]); assert.equal(count(paid, id), 1);
      return `gaps ${gaps(id).join(", ")}s`;
    }),
    check("a long app outage reaches the DLQ, the callback is matched and the job is republished", async () => {
      const id = await accept(); outage.set(id, 4);
      await publish(id);
      const first = (await job(id)).message_id;
      const callback = await until("failure callback", () => callbacks.find((c) => c.body.sourceMessageId === first), 160_000);
      near(gaps(id), [10, 30, 90]);
      assert.deepEqual([callback.status, callback.outcome], [200, "matched"]);
      const dead = (await api("GET", "/v2/dlq")).messages.find((m) => m.messageId === first);
      assert.ok(dead, "message is in the DLQ"); assert.equal(callback.body.dlqId, dead.dlqId);
      assert.equal((await one("select dlq_id from public.job_delivery_failures where message_id = $1", [first])).dlq_id, dead.dlqId);
      assert.equal((await job(id)).status, "queued"); assert.equal(count(paid, id), 0);
      await publish(id); await status(id, "done");
      assert.equal((await job(id)).publish_round, 1); assert.equal(count(paid, id), 1);
      // Resending a dead letter inside the deduplication window is dropped, and the entry is gone.
      const resent = await api("POST", `/v2/dlq/retry/${dead.dlqId}`);
      assert.equal(resent.deduplicated, true);
      assert.ok(!(await api("GET", "/v2/dlq")).messages.some((m) => m.dlqId === dead.dlqId));
      // A late copy that does get through must not pay again.
      const before = count(deliveries, id);
      await new Client().publishJSON({ url: `${APP}/api/jobs/run`, body: { generationId: id } });
      await until("late copy", () => count(deliveries, id) > before, 20_000); await sleep(1_000);
      assert.equal(count(paid, id), 1); assert.equal((await job(id)).status, "done");
      return `gaps ${gaps(id).slice(0, 3).join(", ")}s`;
    }),
  ]);

  await check("the one-minute schedule sends a job whose first publish never happened", async () => {
    execFileSync(process.execPath, [path.join(root, "scripts/qstash-schedules.mjs"), "--publish"], { env: process.env });
    const id = await accept();
    await status(id, "done", 90_000);
    assert.equal(count(paid, id), 1); assert.ok(scheduled.length > 0); assert.equal(scheduled.at(-1).status, 200);
  });

  await check("no job was paid for twice", async () => {
    assert.equal(new Set(paid).size, paid.length);
    return `${paid.length} paid requests, ${deliveries.length} deliveries`;
  });
  server.close(); queue.kill();
  console.log(failed ? `${failed} failed` : "all passed");
  process.exit(failed ? 1 : 0);
}
main().catch((error) => { console.error(error); process.exit(1); });
