/* eslint-disable @typescript-eslint/no-require-imports */
// R2 binding, database and legacy Storage are in-memory fakes.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText, filename);

const OWNER = "10000000-0000-4000-8000-000000000001";
const OTHER = "10000000-0000-4000-8000-000000000002";
const MAP_ID = "10000000-0000-4000-8000-000000000003";
const LOGICAL = `${OWNER}/result.png`;
const KEY = "results/10000000-0000-4000-8000-000000000004.png";
const bytes = new Uint8Array([1, 2, 3]);
let user;
let mapped;
let objects;
let events;
let failRemove;

function reset() {
  user = { id: OWNER };
  mapped = null;
  objects = new Map();
  events = [];
  failRemove = false;
}

const cloudflare = { env: { CLICKTOON_IMAGES: {
  get: async (key) => {
    events.push(["R2 get", key]);
    const object = objects.get(key);
    if (!object) return null;
    return { body: new Response(object).body, size: object.length, httpEtag: '"r2-v1"' };
  },
  put: async (key, value) => {
    events.push(["R2 put", key]);
    objects.set(key, Uint8Array.from(value));
  },
  delete: async (keys) => {
    events.push(["R2 delete", keys]);
    for (const key of [keys].flat()) objects.delete(key);
  },
} } };

const sb = {
  from: (name) => {
    assert.equal(name, "image_object_map");
    let fields;
    let update;
    let selectedPaths;
    const chain = {
      select: (value) => { fields = value; return chain; },
      eq: () => chain,
      in: (column, paths) => {
        if (column === "source_path") selectedPaths = paths;
        return chain;
      },
      update: (value) => { update = value; return chain; },
      maybeSingle: async () => ({ data: mapped, error: null }),
      then: (resolve) => {
        if (update) {
          mapped = { ...mapped, ...update };
          return resolve({ data: null, error: null });
        }
        assert.ok(fields.includes("copy_state"));
        events.push(["links query", selectedPaths]);
        return resolve({ data: mapped && selectedPaths?.includes(mapped.source_path) ? [mapped] : [], error: null });
      },
    };
    return chain;
  },
  rpc: (name, args) => {
    if (name === "private_image_source") {
      events.push(["authorize", args]);
      const allowed = args.p_id === MAP_ID && args.p_owner === OWNER && mapped?.copy_state === "verified";
      return { maybeSingle: async () => ({ data: allowed ? mapped : null, error: null }) };
    }
    if (name === "publish_image_object") {
      events.push(["publish", args]);
      const prior = mapped;
      const published = !prior || (prior.copy_state !== "deleted" && args.p_upsert);
      if (published) mapped = mapping({ r2_key: args.p_r2_key, content_type: args.p_content_type, source_version: null });
      return { single: async () => ({ data: { published, previous_r2_key: prior?.r2_key ?? null }, error: null }) };
    }
    assert.equal(name, "tombstone_image_objects");
    assert.deepEqual(args.p_paths, [LOGICAL]);
    events.push(["tombstone", LOGICAL]);
    mapped = { ...mapped, copy_state: "deleted" };
    return Promise.resolve({ data: [mapped.r2_key], error: null });
  },
  storage: { from: (bucket) => ({
    remove: async (paths) => {
      events.push(["legacy delete", bucket, paths]);
      return { error: failRemove ? new Error("Legacy temporarily unavailable") : null };
    },
  }) },
};

const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@opennextjs/cloudflare") return { getCloudflareContext: () => cloudflare };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return {
    serverSupabase: () => sb,
    signedUrls: async (bucket, paths) => new Map(paths.map((p) => [p, `https://legacy.example/${bucket}/${p}`])),
    storageObject: async (bucket, p, tag) => {
      events.push(["legacy GET", bucket, p, tag]);
      return new Response("old", { headers: { "content-type": "image/png", "x-path": p } });
    },
  };
  if (name.startsWith("@/")) return load.call(this, path.join(__dirname, "..", name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};

const { readImage, uploadImage, removeImages, imageUrls } = require("../lib/storage/images.ts");
const { GET } = require("../app/api/private-images/[id]/route.ts");

const mapping = (extra) => ({
  id: MAP_ID, source_bucket: "results", source_path: LOGICAL, r2_key: KEY,
  source_version: "legacy-v1", content_type: "image/png", copy_state: "verified", ...extra,
});
const request = () => GET(new Request(`https://clicktoon.example/api/private-images/${MAP_ID}`), { params: Promise.resolve({ id: MAP_ID }) });

test("reads use R2 and preserve conditional responses, then fall back for a copied object's miss only", async () => {
  reset();
  mapped = mapping();
  objects.set(KEY, bytes);
  const response = await readImage("results", LOGICAL);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
  assert.equal((await readImage("results", LOGICAL, '"r2-v1"')).status, 304);
  assert.equal(events.some(([call]) => call === "legacy GET"), false);

  objects.delete(KEY);
  assert.equal(await (await readImage("results", LOGICAL)).text(), "old");
  mapped = mapping({ source_version: null });
  assert.equal((await readImage("results", LOGICAL)).status, 404);
  assert.equal(events.filter(([call]) => call === "legacy GET").length, 1);
});

test("uploads publish opaque keys and remove only the object replaced by a committed map update", async () => {
  reset();
  mapped = mapping();
  objects.set(KEY, bytes);
  assert.equal((await uploadImage("results", LOGICAL, bytes, { contentType: "image/png", upsert: true })).error, null);
  assert.match(mapped.r2_key, /^results\/[0-9a-f-]{36}\.png$/);
  assert.ok(!mapped.r2_key.includes(OWNER));
  assert.equal(mapped.source_version, null);
  assert.deepEqual([...objects.keys()], [mapped.r2_key]);
  assert.deepEqual(events.map(([name]) => name), ["R2 put", "publish", "R2 delete"]);
  assert.equal(events[1][1].p_sha256, "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81");
  const duplicate = await uploadImage("results", LOGICAL, bytes, { contentType: "image/png", upsert: false });
  assert.ok(duplicate.error);
  assert.deepEqual([...objects.keys()], [mapped.r2_key]);
});

test("deletion tombstones first, blocks fallback, and retains cleanup keys after a partial failure", async () => {
  reset();
  mapped = mapping();
  objects.set(KEY, bytes);
  failRemove = true;
  assert.ok((await removeImages("results", [LOGICAL])).error);
  assert.deepEqual(events.map(([name]) => name), ["tombstone", "R2 delete", "legacy delete"]);
  assert.equal(mapped.r2_key, KEY);
  assert.equal((await readImage("results", LOGICAL)).status, 404);
  failRemove = false;
  assert.equal((await removeImages("results", [LOGICAL])).error, null);
  assert.equal(mapped.r2_key, null);
  assert.equal((await readImage("results", LOGICAL)).status, 404);
  assert.equal(events.some(([name]) => name === "legacy GET"), false);
});

test("private mapped links are opaque, require the active owner and stream without shared caching", async () => {
  reset();
  mapped = mapping();
  objects.set(KEY, bytes);
  const links = await imageUrls("results", [LOGICAL]);
  assert.equal(links.get(LOGICAL), `/api/private-images/${MAP_ID}`);
  const image = await request();
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("cache-control"), "private, no-store");
  assert.equal(image.headers.get("location"), null);
  assert.equal(image.headers.get("x-path"), null);

  user = { id: OTHER };
  assert.equal((await request()).status, 404);
  assert.equal(events.filter(([name]) => name === "R2 get").length, 1);
  user = null;
  assert.equal((await request()).status, 401);
});

test("large link lists use bounded lookups and sign only unmapped paths", async () => {
  reset();
  mapped = mapping();
  const legacyPaths = Array.from({ length: 100 }, (_, index) => `${OWNER}/legacy-${index}.png`);
  const links = await imageUrls("results", [...legacyPaths, LOGICAL, legacyPaths[0], null]);
  const queries = events.filter(([name]) => name === "links query").map(([, paths]) => paths);
  assert.deepEqual(queries.map((paths) => paths.length), [40, 40, 21]);
  assert.equal(links.get(LOGICAL), `/api/private-images/${MAP_ID}`);
  assert.equal(links.get(legacyPaths[0]), `https://legacy.example/results/${legacyPaths[0]}`);
  assert.equal(links.size, 101);
});
