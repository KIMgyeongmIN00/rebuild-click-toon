/* eslint-disable @typescript-eslint/no-require-imports */
// R2 binding and database are in-memory fakes. There is no Supabase Storage: every miss is a 404.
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
let failR2Delete;
let binding = true;

function reset() {
  user = { id: OWNER };
  mapped = null;
  objects = new Map();
  events = [];
  failR2Delete = false;
  binding = true;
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
    if (failR2Delete) throw new Error("R2 temporarily unavailable");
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
};

const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@opennextjs/cloudflare") return { getCloudflareContext: () => {
    if (!binding) throw new Error("no Worker bindings");
    return cloudflare;
  } };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return { serverSupabase: () => sb };
  if (name.startsWith("@/")) return load.call(this, path.join(__dirname, "..", name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};

const { readImage, uploadImage, removeImages, imageUrls, imageUrl, downloadImage, downloadCuratedImage, copyImage } = require("../lib/storage/images.ts");
const { GET } = require("../app/api/private-images/[id]/route.ts");

const mapping = (extra) => ({
  id: MAP_ID, source_bucket: "results", source_path: LOGICAL, r2_key: KEY,
  content_type: "image/png", copy_state: "verified", ...extra,
});
const request = () => GET(new Request(`https://clicktoon.example/api/private-images/${MAP_ID}`), { params: Promise.resolve({ id: MAP_ID }) });

test("reads use R2 and preserve conditional responses; a miss is a 404, never a Supabase read", async () => {
  reset();
  mapped = mapping();
  objects.set(KEY, bytes);
  const response = await readImage("results", LOGICAL);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
  assert.equal((await readImage("results", LOGICAL, '"r2-v1"')).status, 304);

  objects.delete(KEY);
  assert.equal((await readImage("results", LOGICAL)).status, 404, "mapped object missing from R2");
  mapped = null;
  assert.equal((await readImage("results", LOGICAL)).status, 404, "unmapped path");
  assert.equal((await downloadImage("results", LOGICAL)).error?.message, "Image download failed");
  mapped = mapping({ copy_state: "deleted" });
  objects.set(KEY, bytes);
  assert.equal((await readImage("results", LOGICAL)).status, 404, "deleted map row is never served");
  assert.deepEqual(events.filter(([call]) => call === "R2 get").length, 3, "a deleted row does not even read R2");
});

test("upload then map then read returns the same bytes, and download/copy go through R2", async () => {
  reset();
  assert.equal((await uploadImage("results", LOGICAL, bytes, { contentType: "image/png", upsert: false })).error, null);
  assert.equal(mapped.source_path, LOGICAL);
  assert.deepEqual(new Uint8Array(await (await readImage("results", LOGICAL)).arrayBuffer()), bytes);
  const download = await downloadImage("results", LOGICAL);
  assert.deepEqual(new Uint8Array(await download.data.arrayBuffer()), bytes);
  // copyImage reads the source through R2 and publishes a new object; mapped is a single-row fake,
  // so only the source read and the publish are observed here.
  events.length = 0;
  await copyImage("results", LOGICAL, `${OWNER}/copy.png`);
  assert.deepEqual(events.map(([name]) => name).filter((name) => name !== "authorize").slice(0, 3), ["R2 get", "R2 put", "publish"]);
});

test("without the R2 binding every storage helper fails clearly and none reaches Supabase Storage", async () => {
  reset();
  binding = false;
  mapped = mapping();
  await assert.rejects(readImage("results", LOGICAL), /CLICKTOON_IMAGES binding is missing/);
  assert.ok((await downloadImage("results", LOGICAL)).error);
  assert.ok((await uploadImage("results", LOGICAL, bytes, { contentType: "image/png", upsert: true })).error);
  assert.ok((await removeImages("results", [LOGICAL])).error);
  assert.equal(events.filter(([name]) => name !== "authorize").length, 0, "no R2 or DB call was made");
  // Links are just /api/private-images ids from the map, so they need no binding.
  assert.equal((await imageUrls("results", [LOGICAL])).get(LOGICAL), `/api/private-images/${MAP_ID}`);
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

test("deletion tombstones first, blocks reads, and retains cleanup keys after a partial failure", async () => {
  reset();
  mapped = mapping();
  objects.set(KEY, bytes);
  failR2Delete = true;
  assert.ok((await removeImages("results", [LOGICAL])).error);
  assert.deepEqual(events.map(([name]) => name), ["tombstone", "R2 delete"]);
  assert.equal(mapped.r2_key, KEY, "the key stays for the retry");
  assert.equal((await readImage("results", LOGICAL)).status, 404);
  failR2Delete = false;
  assert.equal((await removeImages("results", [LOGICAL])).error, null);
  assert.equal(mapped.r2_key, null);
  assert.equal(objects.size, 0, "the R2 object is deleted");
  assert.equal((await readImage("results", LOGICAL)).status, 404);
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

test("large link lists use bounded lookups; unmapped paths have no link instead of a Supabase URL", async () => {
  reset();
  mapped = mapping();
  const unmapped = Array.from({ length: 100 }, (_, index) => `${OWNER}/unmapped-${index}.png`);
  const links = await imageUrls("results", [...unmapped, LOGICAL, unmapped[0], null]);
  const queries = events.filter(([name]) => name === "links query").map(([, paths]) => paths);
  assert.deepEqual(queries.map((paths) => paths.length), [40, 40, 21]);
  assert.equal(links.get(LOGICAL), `/api/private-images/${MAP_ID}`);
  assert.equal(links.get(unmapped[0]), null);
  assert.equal(links.size, 101);
  await assert.rejects(imageUrl("results", unmapped[0]), /Image link unavailable/);
  mapped = mapping({ copy_state: "deleted" });
  assert.equal((await imageUrls("results", [LOGICAL])).get(LOGICAL), null);
});

test("curated reference keys read straight from R2 and only the catalog key shape is accepted", async () => {
  reset();
  const key = "curated/10000000-0000-4000-8000-000000000009.png";
  objects.set(key, bytes);
  const found = await downloadCuratedImage(key);
  assert.deepEqual(new Uint8Array(await found.data.arrayBuffer()), bytes);
  assert.ok((await downloadCuratedImage("curated/../results/x.png")).error);
  assert.ok((await downloadCuratedImage(`results/${OWNER}.png`)).error, "user objects are not curated keys");
  binding = false;
  assert.ok((await downloadCuratedImage(key)).error, "no binding is an error, not a Supabase read");
});

test("recovery distinguishes R2 transport errors from confirmed missing objects", async () => {
  reset();
  mapped = mapping();
  const bucket = cloudflare.env.CLICKTOON_IMAGES;
  const original = bucket.get;
  try {
    bucket.get = async () => { throw new Error("temporary outage"); };
    assert.equal((await readImage("results", LOGICAL)).status, 404);
    await assert.rejects(readImage("results", LOGICAL, null, { strict: true }), /temporary outage/);
  } finally { bucket.get = original; }
  assert.equal((await readImage("results", LOGICAL, null, { strict: true })).status, 404);
});
