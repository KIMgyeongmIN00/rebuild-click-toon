/* eslint-disable @typescript-eslint/no-require-imports */
// Public payloads carry no owner or character ids, and /api/public-images serves only public
// pictures (docs/rebuild/features/feed/2026-12-06-feed-image-privacy.md).
// node --test scripts/test-public-image-privacy.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

// Fixtures. Storage paths hold the owner's auth id and a character id, as in production.
const OWNER = "5b0f7a52-1c2d-4e3f-8a9b-0c1d2e3f4a5b";
const CHARACTER = "c4a1e0f2-9b8d-4c7e-8f6a-1b2c3d4e5f60";
const PUBLIC = "3f9a0c1d2e";
const POSE = "22222222-2222-4222-8222-222222222222";
const POSE_WITH_IMAGE = "33333333-3333-4333-8333-333333333333";
const PRIVATE_POSE = "44444444-4444-4444-8444-444444444444";
const DELETED_POSE = "55555555-5555-4555-8555-555555555555";
const RESULT = "11111111-1111-4111-8111-111111111111";
const SHOWN_RESULT = "66666666-6666-4666-8666-666666666666"; // private, but shown by POSE_WITH_IMAGE
const PRIVATE_RESULT = "77777777-7777-4777-8777-777777777777";
const UNFINISHED = "88888888-8888-4888-8888-888888888888";
const SECRETS = [OWNER, CHARACTER];
const PRIVATE_TITLE = "owner-only result title";
const PUBLIC_TITLE = "공개한 작품 제목"; // a public result shows its title (QA: 제목이 피드에 보인다)

let tables;
let rpcs;
const { createImageStore } = require("./fake-image-store.cjs");
let store = createImageStore();
let user = null;
const afterTasks = [];
const { createUltimateRigPose } = require("../lib/pose/ultimate-rig.ts");
const figure = { id: "f1", characterId: CHARACTER, bones: {}, ultimateRigPose: createUltimateRigPose(), position: [0, 0, 0], rotationY: 0, scale: 1 };
const pose = (id, extra = {}) => ({
  id, owner: OWNER, name: "공개 자세", scope: "scene", data: { figures: [figure] }, tags: [], collection_id: null,
  thumb_path: `${OWNER}/${id}.webp`, visibility: "composition", result_generation_id: null, created_at: "2026-12-05T01:00:00+00:00",
  description: null, deleted_at: null, ...extra,
});
const generation = (id, extra = {}) => ({
  id, owner: OWNER, character_id: CHARACTER, pose: { figures: [figure], style: "color_webtoon" }, status: "done",
  result_path: `${CHARACTER}/${id}.png`, visibility: "composition", created_at: "2026-12-05T02:00:00+00:00", published_at: null, extra_prompt: "x", title: PRIVATE_TITLE, ...extra,
});

function reset() {
  user = null;
  // R2 holds every picture; only the public checks decide what is served.
  store = createImageStore();
  store.etag = '"v1"';
  for (const id of [POSE, POSE_WITH_IMAGE, PRIVATE_POSE, DELETED_POSE]) store.seed("pose-thumbs", `${OWNER}/${id}.webp`, new Uint8Array([1, 2, 3]), "image/webp");
  for (const id of [RESULT, SHOWN_RESULT, PRIVATE_RESULT]) store.seed("results", `${CHARACTER}/${id}.png`, new Uint8Array([1, 2, 3]), "image/png");
  tables = {
    saved_poses: [
      pose(POSE),
      pose(POSE_WITH_IMAGE, { visibility: "with_image", result_generation_id: SHOWN_RESULT }),
      pose(PRIVATE_POSE, { visibility: "private" }),
      pose(DELETED_POSE, { deleted_at: "2026-12-05T03:00:00+00:00" }),
    ],
    generations: [
      generation(RESULT, { title: PUBLIC_TITLE }),
      generation(SHOWN_RESULT, { visibility: "private" }),
      generation(PRIVATE_RESULT, { visibility: "private" }),
      generation(UNFINISHED, { status: "running", result_path: null }),
    ],
    creator_profiles: [{ user_id: OWNER, public_id: PUBLIC, nickname: null, avatar_path: null }],
    composition_likes: [], generation_likes: [], composition_uses: [],
  };
  const feedRow = (row, kind) => kind === "pose"
    ? { kind, ...row, result_path: null, uses_7d: 2, likes: 1 }
    : { kind, id: row.id, owner: row.owner, name: null, scope: "scene", data: row.pose, tags: [], description: null, thumb_path: null,
      visibility: row.visibility, result_generation_id: row.id, result_path: row.result_path, created_at: row.created_at, uses_7d: 0, likes: 3 };
  rpcs = {
    feed_items: () => ({ data: [feedRow(tables.generations[0], "result"), feedRow(tables.saved_poses[0], "pose"), feedRow(tables.saved_poses[1], "pose")], error: null }),
    creator_works_page_v2: () => ({ data: [feedRow(tables.generations[0], "result"), feedRow(tables.saved_poses[0], "pose"), feedRow(tables.saved_poses[1], "pose")], error: null }),
    ensure_creator_profiles: ({ p_users }) => ({ data: tables.creator_profiles.filter((row) => p_users.includes(row.user_id)), error: null }),
    popular_by_likes: ({ p_kind }) => ({ data: p_kind === "pose"
      ? [{ composition_key: `saved:${POSE}`, likes: 4, rank: 1, previous_rank: null }, { composition_key: `saved:${POSE_WITH_IMAGE}`, likes: 2, rank: 2, previous_rank: 1 }]
      : [{ composition_key: `result:${RESULT}`, likes: 3, rank: 1, previous_rank: null }], error: null }),
  };
}

function from(table) {
  const filters = [];
  let head = false;
  let limit = Infinity;
  const rows = () => (tables[table] ?? []).filter((row) => filters.every((keep) => keep(row))).slice(0, limit);
  const chain = {
    select: (_cols, options) => { head = !!options?.head; return chain; },
    eq: (col, value) => { filters.push((row) => row[col] === value); return chain; },
    neq: (col, value) => { filters.push((row) => row[col] !== value); return chain; },
    is: (col, value) => { filters.push((row) => (row[col] ?? null) === value); return chain; },
    in: (col, values) => { filters.push((row) => values.includes(row[col])); return chain; },
    not: (col, op, value) => { filters.push((row) => !(op === "is" && value === null ? row[col] == null : false)); return chain; },
    gt: () => chain, order: () => chain,
    limit: (n) => { limit = n; return chain; },
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve) => resolve(head ? { data: null, count: rows().length, error: null } : { data: rows(), error: null }),
  };
  return chain;
}
const client = {
  from: (table) => (table === "image_object_map" ? store.from() : from(table)),
  rpc: (name, args) => store.rpc(name, args) ?? Promise.resolve(rpcs[name] ? rpcs[name](args) : { data: null, error: { code: "PGRST202", message: `no ${name}` } }),
};
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "next/server") {
    const json = (body, init) => ({ body, status: init?.status ?? 200, headers: init?.headers ?? {} });
    return { NextResponse: { json }, NextRequest: class {}, after: (fn) => { afterTasks.push(fn); } };
  }
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@opennextjs/cloudflare") return { getCloudflareContext: () => store.cloudflare };
  if (name === "@/lib/supabase/server") return { RESULT_BUCKET: "results", REF_BUCKET: "refs", serverSupabase: () => client };
  if (name.startsWith("@/")) return load.call(this, path.join(__dirname, "..", name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};

const { GET: feedRoute } = require("../app/api/feed/route.ts");
const { GET: feedDetailRoute } = require("../app/api/feed/[id]/route.ts");
const { GET: popularRoute } = require("../app/api/compositions/popular/route.ts");
const { GET: creatorRoute } = require("../app/api/creators/[id]/route.ts");
const { GET: publicPoseRoute } = require("../app/api/saved-poses/[id]/public/route.ts");
const { GET: imageRoute } = require("../app/api/public-images/[kind]/[id]/route.ts");
const { cursorTime } = require("../lib/server/feed.ts");

const url = (p) => ({ nextUrl: new URL(`https://app.example${p}`), headers: new Headers() });
const params = (value) => ({ params: Promise.resolve(value) });

/** Every public answer, serialized as the browser would receive it. */
async function publicPayloads() {
  return {
    feed: (await feedRoute(url("/api/feed?sort=latest"))).body,
    popularPose: (await popularRoute(url("/api/compositions/popular?kind=pose&window=week"))).body,
    popularResult: (await popularRoute(url("/api/compositions/popular?kind=result&window=week"))).body,
    detailResult: (await feedDetailRoute(url(`/api/feed/${RESULT}`), params({ id: RESULT }))).body,
    detailPose: (await feedDetailRoute(url(`/api/feed/${POSE}`), params({ id: POSE }))).body,
    detailWithImage: (await feedDetailRoute(url(`/api/feed/${POSE_WITH_IMAGE}`), params({ id: POSE_WITH_IMAGE }))).body,
    creator: (await creatorRoute(url(`/api/creators/${PUBLIC}`), params({ id: PUBLIC }))).body,
    publicPose: (await publicPoseRoute(url(`/api/saved-poses/${POSE}/public`), params({ id: POSE }))).body,
  };
}

const UUIDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

test("feed, popular, feed detail and creator profile carry no owner or character id", async () => {
  reset();
  const payloads = await publicPayloads();
  for (const [name, body] of Object.entries(payloads)) {
    const text = JSON.stringify(body);
    assert.ok(text.length > 20, `${name} answered`);
    for (const secret of SECRETS) assert.ok(!text.includes(secret), `${name} leaks ${secret === OWNER ? "the owner id" : "a character id"}`);
    assert.ok(!text.includes(PRIVATE_TITLE), `${name} leaks the owner's result title`);
    // Every id left is a public item id (pose or result), never anything else.
    const items = new Set([POSE, POSE_WITH_IMAGE, RESULT, SHOWN_RESULT]);
    for (const id of text.match(UUIDS) ?? []) assert.ok(items.has(id), `${name}: unexpected id ${id}`);
    assert.doesNotMatch(text, /storage\.example\/sign|token=|pose-thumbs|results\//, `${name} holds a storage path`);
  }
  // The public result's own title is shown; a private result's title is in no answer (checked above).
  assert.equal(payloads.feed.items.find((item) => item.id === RESULT).title, PUBLIC_TITLE);
  assert.equal(payloads.detailResult.item.title, PUBLIC_TITLE);
  assert.equal(payloads.popularResult.items[0].result.title, PUBLIC_TITLE);
  assert.equal(payloads.creator.items.find((item) => item.id === RESULT).title, PUBLIC_TITLE);
  // Pictures point at the public image route instead.
  const feedPose = payloads.feed.items.find((item) => item.id === POSE);
  assert.equal(feedPose.thumbUrl, `/api/public-images/saved/${POSE}`);
  assert.equal(payloads.feed.items.find((item) => item.id === RESULT).image, `/api/public-images/result/${RESULT}`);
  assert.equal(payloads.feed.items.find((item) => item.id === POSE_WITH_IMAGE).resultUrl, `/api/public-images/result/${SHOWN_RESULT}`);
  assert.equal(payloads.popularPose.items[0].saved.image, `/api/public-images/saved/${POSE}`);
  assert.equal(payloads.popularResult.items[0].result.image, `/api/public-images/result/${RESULT}`);
  assert.equal(payloads.detailResult.item.image, `/api/public-images/result/${RESULT}`);
  assert.equal(payloads.publicPose.item.thumbUrl, `/api/public-images/saved/${POSE}`);
  assert.deepEqual(payloads.creator.items.map((item) => item.image), [`/api/public-images/card/${RESULT}`, null, `/api/public-images/card/${SHOWN_RESULT}`]);
});

test("public payloads make no storage request (no per-row signing)", async () => {
  reset();
  await publicPayloads();
  assert.equal(store.r2Gets.length + store.reads.length, 0, "a 24-row page costs no R2 or image lookup");
  for (const file of ["lib/server/feed.ts", "app/api/compositions/popular/route.ts", "app/api/saved-poses/[id]/public/route.ts"]) {
    assert.doesNotMatch(fs.readFileSync(file, "utf8"), /signedUrls?\(/, `${file} signs`);
  }
});

test("/api/public-images streams public pictures with short cache and only safe headers", async () => {
  reset();
  const get = (kind, id, headers = {}) => imageRoute(new Request(`https://app.example/api/public-images/${kind}/${id}`, { headers }), params({ kind, id }));
  const thumb = await get("saved", POSE);
  assert.equal(thumb.status, 200);
  assert.deepEqual(store.reads.at(-1), { bucket: "pose-thumbs", path: `${OWNER}/${POSE}.webp` });
  assert.equal(thumb.headers.get("content-type"), "image/webp");
  assert.equal(thumb.headers.get("cache-control"), "private, max-age=300, must-revalidate");
  assert.doesNotMatch(thumb.headers.get("cache-control"), /immutable/);
  assert.equal(thumb.headers.get("x-content-type-options"), "nosniff");
  assert.equal(thumb.headers.get("etag"), '"v1"');
  assert.equal(thumb.headers.get("location"), null, "never a redirect to a signed URL");
  const headerText = JSON.stringify([...thumb.headers]);
  for (const secret of SECRETS) assert.ok(!headerText.includes(secret), "headers name the storage path");
  assert.deepEqual([...new Uint8Array(await thumb.arrayBuffer())], [1, 2, 3]);

  const picture = await get("result", RESULT);
  assert.equal(picture.status, 200);
  assert.equal(picture.headers.get("content-type"), "image/png");
  assert.equal(store.reads.at(-1).path, `${CHARACTER}/${RESULT}.png`);
  // A private result shown with a public pose ("결과 그림과 함께 공개") is served too.
  assert.equal((await get("result", SHOWN_RESULT)).status, 200);
  // Revalidation: R2's ETag match answers 304.
  const again = await get("saved", POSE, { "if-none-match": '"v1"' });
  assert.equal(again.status, 304);
  assert.equal(again.headers.get("etag"), '"v1"');
});

test("a public avatar routes through its version and a replaced version is refused", async () => {
  reset();
  const version = "0011223344556677.webp";
  const id = `${PUBLIC}-${version}`;
  tables.creator_profiles[0].avatar_path = `${PUBLIC}/${version}`;
  const payload = await publicPayloads();
  assert.equal(payload.creator.creator.avatar, `/api/public-images/avatar/${id}`);
  const get = () => imageRoute(new Request(`https://app.example/api/public-images/avatar/${id}`), params({ kind: "avatar", id }));
  store.seed("avatars", `${PUBLIC}/${version}`, new Uint8Array([1, 2, 3]), "image/webp");
  assert.equal((await get()).status, 200);
  assert.deepEqual(store.reads.at(-1), { bucket: "avatars", path: `${PUBLIC}/${version}` });
  tables.creator_profiles[0].avatar_path = `${PUBLIC}/1111222233334444.webp`;
  const previousReads = store.reads.length;
  assert.equal((await get()).status, 404);
  assert.equal(store.reads.length, previousReads);
});

test("/api/public-images: private, deleted, unfinished, unknown or malformed → 404 without touching R2", async () => {
  reset();
  const get = (kind, id) => imageRoute(new Request(`https://app.example/api/public-images/${kind}/${id}`), params({ kind, id }));
  for (const [kind, id] of [
    ["saved", PRIVATE_POSE], ["saved", DELETED_POSE], ["saved", "99999999-9999-4999-8999-999999999999"],
    ["result", PRIVATE_RESULT], ["result", UNFINISHED], ["result", POSE], ["saved", RESULT],
    ["saved", "../x"], ["result", `${OWNER}/x`], ["avatar", POSE], ["refs", RESULT], ["card", PRIVATE_RESULT], ["card", UNFINISHED], ["card", POSE],
  ]) {
    const res = await get(kind, id);
    assert.equal(res.status, 404, `${kind}/${id}`);
    assert.equal(res.headers["Cache-Control"], "private, no-store");
  }
  assert.equal(store.reads.length + store.r2Gets.length, 0, "R2 is not asked for anything that is not public");
  // Un-publishing takes effect on the next request (the browser keeps it at most max-age).
  tables.saved_poses[0].visibility = "private";
  assert.equal((await get("saved", POSE)).status, 404);
  // A pose shown with its result, then deleted: the picture is no longer served.
  tables.saved_poses[1].deleted_at = "2026-12-06T00:00:00+00:00";
  assert.equal((await get("result", SHOWN_RESULT)).status, 404);
  // Storage answering with something that is not a plain picture (SVG can run script) is not passed on.
  tables.saved_poses[0].visibility = "composition";
  tables.saved_poses[0].thumb_path = `${OWNER}/${POSE}.svg`;
  store.seed("pose-thumbs", `${OWNER}/${POSE}.svg`, new Uint8Array([1, 2, 3]), "image/svg+xml");
  assert.equal((await get("saved", POSE)).status, 404);
});

test("feed and profile cursors accept only the ISO times they hand out", () => {
  assert.equal(cursorTime("2026-12-04T01:00:00.123456+00:00"), "2026-12-04T01:00:00.123456+00:00");
  assert.equal(cursorTime("2026-12-04T01:00:00Z"), "2026-12-04T01:00:00Z");
  for (const bad of ["2026", "nope", "2026-12-04", "Thu, 04 Dec 2026 01:00:00 GMT", "2026-13-40T99:00:00Z", "", null]) assert.equal(cursorTime(bad), null, String(bad));
});

test("/api/public-images: edge copy is keyed by kind+id, filled only by a 200, and answers 304", async () => {
  reset();
  const edgeStore = new Map();
  const edge = {
    match: async (req) => edgeStore.get(req.url)?.clone(),
    put: async (req, res) => { edgeStore.set(req.url, res); },
  };
  globalThis.caches = { default: edge };
  try {
    const get = (kind, id, headers = {}) => imageRoute(new Request(`https://app.example/api/public-images/${kind}/${id}?utm=1`, { headers: { cookie: "sb=secret", ...headers } }), params({ kind, id }));
    afterTasks.length = 0;
    assert.equal((await get("saved", PRIVATE_POSE)).status, 404);
    assert.equal(afterTasks.length, 0, "a 404 is never stored at the edge");
    assert.equal((await get("saved", POSE, { "if-none-match": '"v1"' })).status, 304);
    assert.equal(afterTasks.length, 0, "a 304 is never stored");
    assert.equal((await get("saved", POSE)).status, 200);
    for (const task of afterTasks.splice(0)) await task();
    assert.deepEqual([...edgeStore.keys()], [`https://app.example/api/public-images/saved/${POSE}`], "key is the path: no query, no user");
    const calls = store.reads.length;
    const hit = await get("saved", POSE);
    assert.equal(hit.status, 200);
    assert.equal(store.reads.length, calls, "an edge hit does not reach R2");
    assert.equal(hit.headers.get("cache-control"), "private, max-age=300, must-revalidate");
    assert.equal((await get("saved", POSE, { "if-none-match": '"v1"' })).status, 304);
    assert.equal(store.reads.length, calls);
  } finally { delete globalThis.caches; }
});

test("/api/public-images: a public item whose picture is not in R2 is a 404 with no storage fallback", async () => {
  reset();
  const get = (kind, id) => imageRoute(new Request(`https://app.example/api/public-images/${kind}/${id}`), params({ kind, id }));
  assert.equal((await get("saved", POSE)).status, 200);
  // Map row removed: nothing else may answer for it.
  store.rows.splice(store.rows.indexOf(store.row("pose-thumbs", `${OWNER}/${POSE}.webp`)), 1);
  assert.equal((await get("saved", POSE)).status, 404);
  // Map row deleted: the object is never served even if the bytes are still in R2.
  store.row("results", `${CHARACTER}/${RESULT}.png`).copy_state = "deleted";
  assert.equal((await get("result", RESULT)).status, 404);
  // Object missing in R2 although the row says verified.
  store.objects.delete(store.row("pose-thumbs", `${OWNER}/${POSE_WITH_IMAGE}.webp`).r2_key);
  assert.equal((await get("saved", POSE_WITH_IMAGE)).status, 404);
});

test("/api/public-images/card: one small WebP per result, kept internally, 304 without a new transformation", async () => {
  reset();
  const edgeStore = new Map();
  globalThis.caches = { default: { match: async (req) => edgeStore.get(req.url)?.clone(), put: async (req, res) => { edgeStore.set(req.url, res); } } };
  const made = [];
  let fail = false;
  store.cloudflare.env.CARD_IMAGES = { input: (stream) => ({ transform: (size) => ({ output: async (format) => {
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    made.push({ size, format, bytes: [...bytes] });
    if (fail) throw new Error("9422");
    return { response: () => new Response(new Uint8Array([9, 9])) };
  } }) }) };
  const errors = console.error;
  try {
    const get = (id, headers = {}, query = "") => imageRoute(new Request(`https://app.example/api/public-images/card/${id}${query}`, { headers }), params({ kind: "card", id }));
    const run = async () => { for (const task of afterTasks.splice(0)) await task(); };
    afterTasks.length = 0;
    const first = await get(RESULT, {}, "?w=5000");
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("content-type"), "image/webp");
    assert.equal(first.headers.get("content-length"), "2");
    assert.equal(first.headers.get("cache-control"), "private, max-age=300, must-revalidate");
    assert.equal(first.headers.get("etag"), '"v1-card"');
    assert.deepEqual([...new Uint8Array(await first.arrayBuffer())], [9, 9]);
    assert.deepEqual(made, [{ size: { width: 640, fit: "scale-down" }, format: { format: "image/webp", quality: 80 }, bytes: [1, 2, 3] }], "the address cannot choose a size");
    await run();
    assert.equal((await get(RESULT)).headers.get("etag"), '"v1-card"');
    assert.equal((await get(RESULT, { "if-none-match": '"v1-card"' })).status, 304);
    assert.equal(made.length, 1, "repeats come from the internal copy");
    edgeStore.clear();
    const same = await get(RESULT, { "if-none-match": '"v1-card"' });
    assert.equal(same.status, 304);
    assert.equal(same.headers.get("etag"), '"v1-card"');
    assert.equal(made.length, 1, "an unchanged original needs no new card");
    // Private again: neither the copy nor the picture is served.
    await get(RESULT); await run();
    tables.generations[0].visibility = "private";
    assert.equal((await get(RESULT)).status, 404);
    tables.generations[0].visibility = "composition";
    // Out of transformations: the original, not kept, so the card comes back later.
    edgeStore.clear(); fail = true; console.error = () => {};
    const original = await get(RESULT, { "if-none-match": '"v1"' });
    assert.equal(original.status, 200);
    assert.equal(original.headers.get("content-type"), "image/png");
    assert.equal(original.headers.get("etag"), '"v1"');
    assert.deepEqual([...new Uint8Array(await original.arrayBuffer())], [1, 2, 3]);
    assert.equal(afterTasks.length, 0);
    fail = false;
    assert.equal((await get(RESULT, { "if-none-match": '"v1"' })).headers.get("content-type"), "image/webp", "the original's tag is not a card");
    // The detail window still gets the original, untouched.
    const before = made.length;
    const detail = await imageRoute(new Request(`https://app.example/api/public-images/result/${RESULT}`), params({ kind: "result", id: RESULT }));
    assert.equal(detail.headers.get("content-type"), "image/png");
    assert.equal(made.length, before);
  } finally { console.error = errors; delete globalThis.caches; delete store.cloudflare.env.CARD_IMAGES; }
});

test("cards use the small picture and the binding stays out of /_next/image", () => {
  const { cardImageUrl } = require("../lib/feed/public-images.ts");
  assert.equal(cardImageUrl(`/api/public-images/result/${RESULT}`), `/api/public-images/card/${RESULT}`);
  assert.equal(cardImageUrl(`/api/public-images/saved/${POSE}`), `/api/public-images/saved/${POSE}`);
  assert.equal(cardImageUrl(null), null);
  assert.match(fs.readFileSync("components/home/composition-feed.tsx", "utf8"), /image: cardImageUrl\(item\.image\)/);
  const wrangler = fs.readFileSync("wrangler.jsonc", "utf8");
  assert.match(wrangler, /"images": \{ "binding": "CARD_IMAGES" \}/);
  assert.doesNotMatch(wrangler, /"binding": "IMAGES"/);
});
