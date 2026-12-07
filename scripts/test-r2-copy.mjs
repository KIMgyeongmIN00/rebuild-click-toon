import assert from "node:assert/strict";
import test from "node:test";
import { copyImageObjects, createImageCopyDatabase } from "./copy-image-storage-r2.mjs";
import { createR2Client } from "./r2-rest.mjs";

const body = Buffer.from("89504e470d0a1a0a1122", "hex");
const mime = "image/png";
const privatePath = "private-owner-id/paint.png";
const initial = { id: "8fd44d65-6abe-4c70-880d-cc9ab22f41c6", bucket: "results", path: privatePath,
  version: "original", size: body.length, contentType: mime, etag: '"source-etag"', map: null };
const response = (data = body, type = mime, tag = '"source-etag"') => new Response(data, {
  headers: { "content-type": type, etag: tag },
});

function fixture(overrides = {}) {
  const rows = new Map([[initial.id, structuredClone(initial)]]);
  const target = new Map();
  let published = 0;
  let puts = 0;
  const db = {
    inventory: async () => structuredClone([...rows.values()]),
    publish: async (staged) => {
      const result = new Set();
      for (const proof of staged) {
        const entry = rows.get(proof.source.id);
        if (!entry || entry.version !== proof.source.version || (entry.map && !entry.map.version)) continue;
        entry.map = { state: "verified", version: entry.version, r2Key: proof.r2Key,
          size: proof.size, contentType: proof.contentType, sha256: proof.sha256 };
        result.add(entry.id);
        published++;
      }
      return result;
    },
  };
  const r2 = {
    get: async (key) => target.has(key) ? response(target.get(key)) : null,
    put: async (key, bytes) => {
      puts++;
      target.set(key, Buffer.from(bytes));
      return { key, size: String(bytes.length) };
    },
    async *list() {
      for (const [key, bytes] of target) yield { key, size: bytes.length };
    },
  };
  const copy = () => copyImageObjects({ db, source: async () => response(), r2, ...overrides });
  return { rows, target, db, r2, copy, published: () => published, puts: () => puts };
}

test("matches source and R2 object counts and bytes with stable opaque keys and retry verification", async () => {
  const fx = fixture();
  const first = await fx.copy();
  assert.equal(first.complete, true);
  assert.equal(first.copied, 1);
  assert.equal(first.reverified, 0);
  assert.equal(first.source.results.objects, 1);
  assert.equal(first.verified.results.objects, 1);
  assert.equal(first.source.results.bytes, body.length);
  assert.deepEqual(first.source, first.verified);
  const key = fx.rows.get(initial.id).map.r2Key;
  assert.match(key, /^results\/[0-9a-f-]{36}\.png$/);
  for (const part of [privatePath, "private-owner-id", initial.id]) assert.ok(!key.includes(part));
  assert.equal(first.additionalR2Objects, 0);
  assert.ok(!JSON.stringify(first).includes(initial.path), "progress must not leak data");
  const second = await fx.copy();
  assert.equal(second.complete, true);
  assert.equal(second.reverified, 1);
  assert.equal(second.copied, 0);
  assert.equal(fx.published(), 1);
  assert.equal(fx.puts(), 1);
});

test("same-size readback with a different hash is not published", async () => {
  const fx = fixture();
  const original = fx.r2.put;
  fx.r2.put = (key, bytes) => original(key, Buffer.from(bytes.map((value, index) => index === 9 ? value ^ 1 : value)));
  const report = await fx.copy();
  assert.equal(report.complete, false);
  assert.equal(report.failed, 1);
  assert.equal(report.verified.results.objects, 0);
  assert.equal(fx.published(), 0);
});

test("source size and version both have to match inventory", async () => {
  const wrongSource = [
    () => response(body.subarray(0, 9)),
    () => response(Buffer.concat([body, body])),
    () => response(body, mime, '"drifted-etag"'),
  ];
  for (const source of wrongSource) {
    const fx = fixture({ source });
    const report = await fx.copy();
    assert.equal(report.failed, 1);
    assert.equal(fx.puts(), 0);
    assert.equal(fx.published(), 0);
  }
});

test("an old snapshot cannot publish over a newer source or a protected mapping", async () => {
  for (const copyState of ["changed", "deleted", "native"]) {
    const fx = fixture();
    const put = fx.r2.put;
    fx.r2.put = (key, bytes) => {
      const row = fx.rows.get(initial.id);
      if (copyState === "changed") row.version = "updated";
      else row.map = { version: null, state: copyState === "deleted" ? "deleted" : "verified" };
      return put(key, bytes);
    };
    const report = await fx.copy();
    assert.equal(report.complete, false);
    assert.equal(report.conflicts, 1);
    assert.equal(fx.published(), 0);
    assert.equal(report.changed, copyState === "changed" ? 1 : 0);
  }
});

test("detects new source versions and R2 count or byte-size discrepancies on the final scan", async () => {
  const fx = fixture();
  fx.r2.list = async function* () {
    fx.rows.set("another-object", { ...initial, id: "another-object", version: "new" });
    for (const [key, bytes] of fx.target) yield { key, size: bytes.length + 1 };
  };
  const report = await fx.copy();
  assert.equal(report.complete, false);
  assert.equal(report.changed, 1);
  assert.equal(report.source.results.objects, 2);
  assert.equal(report.verified.results.objects, 0);
  assert.equal(report.additionalR2Objects, 1);
});

test("SQL inventory pages forward and publishes under a version lock with a legacy-only CAS", async () => {
  const sql = [];
  const ids = Array.from({ length: 250 }, (_, index) => ({ id: String(index) }));
  const db = createImageCopyDatabase(async (statement) => {
    sql.push(statement);
    if (sql.length === 1) return ids;
    if (sql.length === 2) return [initial];
    return [initial.id];
  });
  assert.equal((await db.inventory()).length, 251);
  assert.match(sql[0], /order by o\.id limit 250/);
  assert.match(sql[1], /and o\.id > /);
  assert.deepEqual(await db.publish([{ source: initial, r2Key: "results/id.png", size: body.length, contentType: mime, sha256: "hash" }]), new Set([initial.id]));
  assert.match(sql[2], /where concat\(o\.id::text.+\) = r\.version\s+for share of o/);
  assert.match(sql[2], /active_map\.copy_state = 'verified' and active_map\.source_version is not null/);
  assert.match(sql[2], /select e\.old_version from eligible/);
  assert.ok(!sql[2].includes(privatePath));
});

test("R2 REST uses raw PUT bytes, escapes segments, follows cursors and reports missing as null", async () => {
  const seen = [];
  const client = createR2Client("bucket-example", {
    env: { CLOUDFLARE_ACCOUNT_ID: "example-account", CLOUDFLARE_API_TOKEN: "fixture" },
    fetchImpl: async (url, init) => {
      seen.push({ url, init });
      if (init.method === "PUT") return Response.json({ success: true, result: { key: "folder/file #.png", size: String(body.length) } });
      if (url.endsWith("/missing")) return new Response(null, { status: 404 });
      if (!url.includes("?")) return response();
      if (!url.includes("cursor=")) return Response.json({ success: true, result: [{ key: "page-1" }], result_info: { is_truncated: true, cursor: "+next=" } });
      return Response.json({ success: true, result: [{ key: "page-2" }], result_info: { is_truncated: false } });
    },
  });
  const key = "folder/file #.png";
  assert.equal((await client.put(key, body, mime)).key, key);
  assert.match(seen[0].url, /\/objects\/folder\/file%20%23\.png$/);
  assert.equal(seen[0].init.headers["Content-Type"], mime);
  assert.deepEqual(seen[0].init.body, body);
  assert.equal((await client.get(key)).headers.get("content-type"), mime);
  assert.equal(await client.get("missing"), null);
  const keys = [];
  for await (const value of client.list()) keys.push(value.key);
  assert.deepEqual(keys, ["page-1", "page-2"]);
  assert.match(seen.at(-1).url, /cursor=%2Bnext%3D/);
});
