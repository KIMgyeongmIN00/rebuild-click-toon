/* eslint-disable @typescript-eslint/no-require-imports */
// QA-10 public creator profile: nickname rules, default name, public payload shape,
// profile picture checks and the routes. node --test scripts/test-creator-profile.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const OWNER = "5b0f7a52-1c2d-4e3f-8a9b-0c1d2e3f4a5b";
const EMAIL = "someone@example.com";
const PUBLIC = "3f9a0c1d2e";
const { createImageStore } = require("./fake-image-store.cjs");
let store = createImageStore();

// A small fake of the service-role client: tables for .from(), handlers for .rpc().
let user = { id: OWNER, email: EMAIL };
let tables = {};
let rpcs = {};
let updates = [];
let updateError = null;
let uploads = [];
let removed = [];
let afterUpload = async () => {};
function from(table) {
  if (table === "image_object_map") return store.from();
  const filters = [];
  let patch = null;
  const rows = () => (tables[table] ?? []).filter((row) => filters.every((keep) => keep(row)));
  const single = async () => {
    const row = rows()[0];
    if (patch) {
      updates.push({ table, patch });
      if (row && (!updateError || updateError.committed)) Object.assign(row, patch);
      if (updateError) return { data: null, error: updateError };
    }
    return { data: row ? { ...row } : null, error: null };
  };
  const chain = {
    select: () => chain,
    eq: (col, value) => { filters.push((row) => row[col] === value); return chain; },
    neq: (col, value) => { filters.push((row) => row[col] !== value); return chain; },
    is: (col, value) => { filters.push((row) => (row[col] ?? null) === value); return chain; },
    gt: () => chain, in: () => chain, order: () => chain,
    update: (values) => { patch = values; return chain; },
    maybeSingle: single,
    single,
    then: (resolve) => resolve({ data: rows(), error: null, count: rows().length }),
  };
  return chain;
}
const client = {
  from,
  rpc: (name, args) => store.rpc(name, args) ?? (rpcs[name] ? Promise.resolve(rpcs[name](args)) : Promise.resolve({ data: null, error: { message: `no ${name}` } })),
};
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "next/server") {
    const json = (body, init) => ({ body, status: init?.status ?? 200, headers: init?.headers ?? {} });
    return { NextResponse: { json }, NextRequest: class {} };
  }
  if (name === "@opennextjs/cloudflare") return { getCloudflareContext: () => store.cloudflare };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return { RESULT_BUCKET: "results", serverSupabase: () => client };
  if (name.startsWith("@/")) return load.call(this, path.join(__dirname, "..", name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};

const creator = require("../lib/feed/creator.ts");
const { decodeAvatar } = require("../lib/server/avatar-image.ts");
const { createUltimateRigPose } = require("../lib/pose/ultimate-rig.ts");
const { GET: creatorRoute } = require("../app/api/creators/[id]/route.ts");
const { GET: feedRoute } = require("../app/api/feed/route.ts");
const { GET: meRoute, PATCH: nicknameRoute } = require("../app/api/profile/route.ts");
const { PUT: avatarRoute, DELETE: avatarDelete } = require("../app/api/profile/avatar/route.ts");

const figure = { id: "f1", characterId: "char-secret", bones: {}, ultimateRigPose: createUltimateRigPose(), position: [0, 0, 0], rotationY: 0, scale: 1 };
const profileRow = () => ({ user_id: OWNER, public_id: PUBLIC, nickname: null, avatar_path: null, email: EMAIL });

function reset() {
  user = { id: OWNER, email: EMAIL };
  tables = { creator_profiles: [profileRow()] };
  updates = []; uploads = []; removed = []; updateError = null;
  afterUpload = async () => {};
  // Avatars live only in R2: uploads and removals are observed on the map/R2 fake.
  store = createImageStore();
  store.beforePublish = async ({ bucket, path, bytes }) => {
    uploads.push({ bucket, path, bytes });
    await afterUpload();
  };
  store.onTombstone = (bucket, path) => {
    removed.push(`${bucket}:${path}`);
    assert.ok(!tables.creator_profiles.some((row) => row.avatar_path === path), "never remove the current avatar");
  };
  rpcs = {
    ensure_creator_profiles: ({ p_users }) => ({ data: tables.creator_profiles.filter((row) => p_users.includes(row.user_id)).map((row) => ({ ...row })), error: null }),
  };
}

/** Every key anywhere in a JSON value, to look for fields that must never be public. */
function allKeys(value, keys = new Set()) {
  if (Array.isArray(value)) value.forEach((item) => allKeys(item, keys));
  else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) { keys.add(key); allKeys(inner, keys); }
  return keys;
}
const FORBIDDEN_KEYS = ["owner", "user_id", "userId", "email", "extraPrompt", "extra_prompt", "prompt", "characterId", "character_id", "result_path", "thumb_path", "avatar_path"];

test("nicknames: length, characters, reserved words, blocklist", () => {
  const ok = (input, expected = input) => assert.deepEqual(creator.checkNickname(input), { ok: true, nickname: expected });
  const no = (input, code) => assert.deepEqual(creator.checkNickname(input), { ok: false, code }, String(input));
  ok("달빛작업실");
  ok("Moon_42");
  ok("  여백  ", "여백");
  ok("가나", "가나");
  ok("가".repeat(12));
  no("가", "NICKNAME_LENGTH");
  no("가".repeat(13), "NICKNAME_LENGTH");
  no(42, "NICKNAME_LENGTH");
  no("두 단어", "NICKNAME_CHARS");
  no("이모지😀", "NICKNAME_CHARS");
  no("<b>x</b>", "NICKNAME_CHARS");
  no("me@mail", "NICKNAME_CHARS");
  no("클릭툰", "NICKNAME_RESERVED");
  no("ClickToon_1", "NICKNAME_RESERVED");
  no("관리자1", "NICKNAME_RESERVED");
  no("Admin", "NICKNAME_RESERVED");
  no("작가3F9A", "NICKNAME_RESERVED");
  no("작가", "NICKNAME_RESERVED");
  no("씨1발", "NICKNAME_BLOCKED");
  no("FuckYou", "NICKNAME_BLOCKED");
  // Decomposed Hangul (NFD) is normalized before the checks.
  ok("달빛".normalize("NFD"), "달빛");
  assert.equal(creator.nicknameKey("Moon_42"), creator.nicknameKey("moon_42"), "unique without case");
});

test("the default name comes from the random public id, not the email or user id", () => {
  assert.equal(creator.defaultCreatorName(PUBLIC), "작가 3F9A");
  const author = creator.toPublicAuthor(profileRow(), null);
  assert.deepEqual(author, { id: PUBLIC, name: "작가 3F9A", avatar: null, named: false });
  assert.equal(creator.toPublicAuthor({ ...profileRow(), nickname: "달빛" }, "https://a/b.webp").name, "달빛");
  assert.ok(!author.name.includes(OWNER.slice(0, 4)) && !author.name.includes("someone"));
});

test("the public author carries exactly id, name, avatar and named", () => {
  const author = creator.toPublicAuthor({ ...profileRow(), nickname: "달빛" }, "https://storage.example/avatars/x.webp");
  assert.deepEqual(Object.keys(author).sort(), [...creator.PUBLIC_AUTHOR_KEYS].sort());
});

test("a profile card picks its fields: no owner, prompt, character or settings", () => {
  const result = {
    kind: "result", id: "r1", image: "https://signed/r1", createdAt: 1, visibility: "composition", figures: [figure], camera: null,
    settings: { style: "color_webtoon", aspect: "3:4", light: null, distortion: null, renderMode: null }, tags: [],
    uses: 1, likes: 2, liked: false, mine: false, owner: OWNER, extraPrompt: "secret", author: null,
  };
  const pose = { kind: "pose", id: "p1", name: "자세", scope: "figure", pose: figure.ultimateRigPose, height: 0, tags: [], createdAt: 2,
    visibility: "composition", collectionId: null, thumbUrl: "https://signed/t", resultGenerationId: null, description: "d", uses: 0, likes: 0, liked: false, mine: false, owner: OWNER };
  for (const work of [creator.toCreatorWork(result), creator.toCreatorWork(pose)]) {
    assert.deepEqual(Object.keys(work).sort(), [...creator.CREATOR_WORK_KEYS].sort());
    for (const key of FORBIDDEN_KEYS) assert.ok(!allKeys(work).has(key), `${key} leaked`);
  }
});

test("GET /api/creators/{id}: public payload keys only, no email, user id, private prompt or characters", async () => {
  reset();
  tables.creator_profiles[0].nickname = "달빛";
  tables.creator_profiles[0].avatar_path = `${PUBLIC}/0011223344556677.webp`;
  let asked = null;
  rpcs.creator_works_page_v2 = (args) => {
    asked = args;
    return { data: [
      { kind: "result", id: "11111111-1111-4111-8111-111111111111", owner: OWNER, name: null, scope: "scene", data: { figures: [figure], extraPrompt: "hidden-prompt" },
        tags: [], description: null, thumb_path: null, visibility: "composition", result_generation_id: null, result_path: "char-secret/r.png", created_at: "2026-12-05T01:00:00.123456+00:00", uses_7d: 3, likes: 1 },
      { kind: "pose", id: "22222222-2222-4222-8222-222222222222", owner: OWNER, name: "공개 자세", scope: "scene", data: { figures: [figure] },
        tags: ["액션"], description: "설명", thumb_path: `${OWNER}/p.webp`, visibility: "composition", result_generation_id: null, result_path: null, created_at: "2026-12-04T01:00:00+00:00", uses_7d: 0, likes: 0 },
    ], error: null };
  };
  const req = (query = "") => ({ nextUrl: new URL(`https://app.example/api/creators/${PUBLIC}${query}`) });
  const res = await creatorRoute(req(), { params: Promise.resolve({ id: PUBLIC }) });
  assert.equal(res.status, 200);
  assert.equal(asked.p_owner, OWNER, "the server resolves the owner itself");
  assert.deepEqual(Object.keys(res.body).sort(), ["creator", "items", "next"]);
  assert.deepEqual(res.body.creator, { id: PUBLIC, name: "달빛", avatar: `/api/public-images/avatar/${PUBLIC}-0011223344556677.webp`, named: true });
  assert.equal(res.body.items.length, 2);
  for (const item of res.body.items) assert.deepEqual(Object.keys(item).sort(), [...creator.CREATOR_WORK_KEYS].sort());
  const text = JSON.stringify(res.body);
  // Pictures go through /api/public-images, so no storage path (<character id>/…) appears (2026-12-06-feed-image-privacy.md).
  for (const secret of [OWNER, EMAIL, "hidden-prompt"]) assert.ok(!text.includes(secret), `${secret} leaked`);
  assert.ok(!text.includes("char-secret"), "no character id, in figures or in a picture URL");
  for (const key of FORBIDDEN_KEYS) assert.ok(!allKeys(res.body).has(key), `${key} leaked`);
  assert.equal(res.body.next, null, "a short page has no next page");
  assert.equal(res.headers["X-Robots-Tag"], "noindex");

  // The cursor is passed on as sent; nonsense is ignored.
  await creatorRoute(req("?before=2026-12-04T01%3A00%3A00.123456%2B00%3A00"), { params: Promise.resolve({ id: PUBLIC }) });
  assert.equal(asked.p_before_at, "2026-12-04T01:00:00.123456+00:00");
  assert.equal(asked.p_before_id, null, "legacy cursor");
  const tiedId = "11111111-1111-4111-8111-111111111111";
  await creatorRoute(req("?before=2026-12-04T01%3A00%3A00.123456%2B00%3A00%7C" + tiedId), { params: Promise.resolve({ id: PUBLIC }) });
  assert.equal(asked.p_before_at, "2026-12-04T01:00:00.123456+00:00");
  assert.equal(asked.p_before_id, tiedId);
  assert.equal(asked.p_limit, 25);
  await creatorRoute(req("?before=nope"), { params: Promise.resolve({ id: PUBLIC }) });
  assert.equal(asked.p_before_at, null);
  await creatorRoute(req("?before=2026"), { params: Promise.resolve({ id: PUBLIC }) });
  assert.equal(asked.p_before_at, null);
});

test("creator pages use the last displayed UUID and exact timestamp only when another row exists", async () => {
  reset();
  const createdAt = "2026-12-04T01:00:00.123456+00:00";
  const rows = Array.from({ length: 25 }, (_, idx) => ({
    id: `00000000-0000-4000-8000-${String(25 - idx).padStart(12, "0")}`,
    kind: "result", owner: OWNER, data: {}, result_path: "verify/result.png",
    visibility: "composition", created_at: createdAt, uses_7d: 0, likes: 0,
  }));
  rpcs.creator_works_page_v2 = () => ({ data: rows, error: null });
  const req = { nextUrl: new URL("https://app.example/") };
  const context = { params: Promise.resolve({ id: PUBLIC }) };
  const full = await creatorRoute(req, context);
  assert.equal(full.body.items.length, 24);
  assert.equal(full.body.next, `${createdAt}|${rows[23].id}`);
  rows.pop();
  assert.equal((await creatorRoute(req, context)).body.next, null);
});

test("GET /api/creators/{id}: unknown, malformed or user-id lookups are 404", async () => {
  reset();
  for (const id of ["0000000000", OWNER, "ABCDEF0123", "../x"]) {
    const res = await creatorRoute({ nextUrl: new URL("https://app.example/") }, { params: Promise.resolve({ id }) });
    assert.equal(res.status, 404, id);
  }
});

test("the feed adds the public author and keeps owner ids on the server", async () => {
  reset();
  user = null;
  rpcs.feed_items_v2 = () => ({ data: [
    { kind: "result", id: "11111111-1111-4111-8111-111111111111", owner: OWNER, name: null, scope: "scene", data: { figures: [figure] }, tags: [], description: null,
      thumb_path: null, visibility: "composition", result_generation_id: null, result_path: "c/r.png", created_at: "2026-12-05T01:00:00+00:00", uses_7d: 0, likes: 0 },
  ], error: null });
  const res = await feedRoute({ nextUrl: new URL("https://app.example/api/feed?sort=latest") });
  assert.deepEqual(res.body.items[0].author, { id: PUBLIC, name: "작가 3F9A", avatar: null, named: false });
  const text = JSON.stringify(res.body);
  assert.ok(!text.includes(OWNER) && !text.includes(EMAIL));
  // Before migration 0012 the lookup fails: the feed still answers, without authors.
  rpcs.ensure_creator_profiles = () => ({ data: null, error: { message: "function does not exist" } });
  const old = await feedRoute({ nextUrl: new URL("https://app.example/api/feed?sort=latest") });
  assert.equal(old.body.items.length, 1);
  assert.equal(old.body.items[0].author, null);
});

test("PATCH /api/profile checks the nickname on the server and maps a duplicate to NICKNAME_TAKEN", async () => {
  reset();
  const req = (body) => ({ json: async () => body });
  user = null;
  assert.equal((await nicknameRoute(req({ nickname: "달빛" }))).status, 401);
  user = { id: OWNER, email: EMAIL };
  assert.equal((await nicknameRoute(req({ nickname: "관리자" }))).body.code, "NICKNAME_RESERVED");
  assert.equal((await nicknameRoute(req({ nickname: "달빛", userId: "x" }))).status, 400, "no other fields");
  assert.equal(updates.length, 0);
  const saved = await nicknameRoute(req({ nickname: " 달빛 " }));
  assert.equal(saved.status, 200);
  assert.deepEqual(updates.at(-1), { table: "creator_profiles", patch: { nickname: "달빛" } });
  assert.deepEqual(saved.body, { author: { id: PUBLIC, name: "달빛", avatar: null, named: true }, nickname: "달빛" });
  assert.ok(!JSON.stringify(saved.body).includes(EMAIL));
  updateError = { code: "23505", message: "duplicate key" };
  const taken = await nicknameRoute(req({ nickname: "Moon" }));
  assert.equal(taken.status, 409);
  assert.equal(taken.body.code, "NICKNAME_TAKEN");
  updateError = null;
  assert.equal((await nicknameRoute(req({ nickname: null }))).body.author.name, "작가 3F9A", "clearing goes back to the default name");
  assert.deepEqual(Object.keys((await meRoute()).body).sort(), ["author", "nickname"]);
});

// --- Profile pictures -----------------------------------------------------------------

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const chunk = (id, data) => Buffer.concat([Buffer.from(id, "ascii"), u32(data.length), data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
function webp({ width = 256, height = 256, extra = [], flags = 0x08 | 0x04 } = {}) {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = flags;
  vp8x.writeUIntLE(width - 1, 4, 3);
  vp8x.writeUIntLE(height - 1, 7, 3);
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  const vp8l = Buffer.concat([Buffer.from([0x2f]), u32(bits >>> 0), Buffer.alloc(20, 7)]);
  const body = Buffer.concat([Buffer.from("WEBP"), chunk("VP8X", vp8x), chunk("VP8L", vp8l), ...extra]);
  return Buffer.concat([Buffer.from("RIFF"), u32(body.length), body]);
}
function jpeg({ width = 256, height = 256, tail = Buffer.alloc(0) } = {}) {
  const seg = (marker, data) => Buffer.concat([Buffer.from([0xff, marker]), Buffer.from([(data.length + 2) >> 8, (data.length + 2) & 0xff]), data]);
  const sof = Buffer.from([8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")),
    seg(0xe1, Buffer.from("Exif\0\0GPS=37.5,127.0", "latin1")),
    seg(0xfe, Buffer.from("comment", "latin1")),
    seg(0xc0, sof),
    seg(0xda, Buffer.from([3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0])),
    Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]), Buffer.from([0xff, 0xd9]), tail,
  ]);
}
const url = (type, bytes) => `data:image/${type};base64,${bytes.toString("base64")}`;

test("profile pictures: WebP keeps the image and loses EXIF/XMP/ICC chunks and flags", () => {
  const input = webp({ extra: [chunk("EXIF", Buffer.from("GPS=37.5,127.0")), chunk("XMP ", Buffer.from("<x:xmpmeta/>"))] });
  const image = decodeAvatar(url("webp", input));
  assert.ok(image);
  assert.equal(image.type, "image/webp");
  assert.deepEqual([image.width, image.height], [256, 256]);
  const out = Buffer.from(image.bytes);
  assert.ok(!out.includes("GPS") && !out.includes("xmpmeta") && !out.includes("EXIF"));
  assert.equal(out.readUInt32LE(4), out.length - 8, "RIFF size matches");
  assert.equal(out[12 + 8] & (0x20 | 0x08 | 0x04), 0, "metadata flags cleared");
  assert.ok(out.includes(Buffer.from("VP8L")));
});

test("profile pictures: JPEG loses APP1 and comments and anything after the end marker", () => {
  const image = decodeAvatar(url("jpeg", jpeg({ tail: Buffer.from("<script>evil</script>") })));
  assert.ok(image);
  assert.equal(image.type, "image/jpeg");
  const out = Buffer.from(image.bytes);
  assert.ok(!out.includes("Exif") && !out.includes("GPS") && !out.includes("comment") && !out.includes("script"));
  assert.ok(out.includes("JFIF"));
  assert.deepEqual([...out.subarray(-2)], [0xff, 0xd9]);
});

test("profile pictures: other files, animation, wrong sizes and big files are refused", () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
  assert.equal(decodeAvatar(url("webp", png)), null, "PNG bytes under a WebP label");
  assert.equal(decodeAvatar(`data:image/png;base64,${png.toString("base64")}`), null);
  assert.equal(decodeAvatar(`data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`), null);
  assert.equal(decodeAvatar(url("webp", webp({ flags: 0x02 }))), null, "animated");
  assert.equal(decodeAvatar(url("webp", webp({ extra: [chunk("ANIM", Buffer.alloc(6))], flags: 0 }))), null);
  assert.equal(decodeAvatar(url("webp", webp({ width: 2048, height: 2048 }))), null, "too large");
  assert.equal(decodeAvatar(url("jpeg", jpeg({ width: 16, height: 16 }))), null, "too small");
  assert.equal(decodeAvatar(url("webp", webp({ extra: [chunk("ABCD", Buffer.alloc(4))] }))), null, "unknown chunk");
  assert.equal(decodeAvatar(url("webp", Buffer.concat([webp(), Buffer.alloc(110 * 1024)]))), null, "over 100KB");
  assert.equal(decodeAvatar(url("webp", webp().subarray(0, 30))), null, "truncated");
  assert.equal(decodeAvatar(42), null);
});

test("PUT/DELETE /api/profile/avatar store under the public id with a random name and remove the old file", async () => {
  reset();
  tables.creator_profiles[0].avatar_path = `${PUBLIC}/aaaaaaaaaaaaaaaa.webp`;
  const oldRow = store.seed("avatars", `${PUBLIC}/aaaaaaaaaaaaaaaa.webp`, new Uint8Array([9]), "image/webp");
  const res = await avatarRoute({ json: async () => ({ image: url("webp", webp({ extra: [chunk("EXIF", Buffer.from("GPS"))] })) }) });
  assert.equal(res.status, 200);
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].bucket, "avatars");
  assert.match(uploads[0].path, new RegExp(`^${PUBLIC}/[0-9a-f]{16}\\.webp$`));
  assert.ok(!uploads[0].path.includes(OWNER));
  assert.ok(!Buffer.from(uploads[0].bytes).includes("GPS"));
  assert.deepEqual(removed, [`avatars:${PUBLIC}/aaaaaaaaaaaaaaaa.webp`]);
  // The replaced photo is gone from R2 and cannot be served again.
  assert.equal(store.objects.has(oldRow.r2_key), false, "old avatar object deleted from R2");
  assert.equal(oldRow.copy_state, "deleted");
  assert.equal(store.row("avatars", uploads[0].path).copy_state, "verified");
  assert.ok(store.objects.has(store.row("avatars", uploads[0].path).r2_key), "new avatar object is in R2");
  assert.equal(res.body.author.avatar, `/api/public-images/avatar/${uploads[0].path.replace("/", "-")}`);

  const bad = await avatarRoute({ json: async () => ({ image: "data:image/webp;base64,AAAA" }) });
  assert.equal(bad.status, 400);
  assert.equal(uploads.length, 1);

  removed = [];
  const cleared = await avatarDelete();
  assert.equal(cleared.body.author.avatar, null);
  assert.deepEqual(removed, [`avatars:${uploads[0].path}`]);
  assert.deepEqual(store.live(), [], "deleting the avatar removes its R2 object");
  assert.equal(store.objects.size, 0);
  user = null;
  assert.equal((await avatarDelete()).status, 401);
});

test("concurrent avatar uploads both succeed and only the last committed file remains", async () => {
  reset();
  const old = `${PUBLIC}/aaaaaaaaaaaaaaaa.webp`;
  tables.creator_profiles[0].avatar_path = old;
  const barrier = Promise.withResolvers();
  afterUpload = async () => {
    if (uploads.length === 2) barrier.resolve();
    await barrier.promise;
  };
  const request = () => ({ json: async () => ({ image: url("webp", webp()) }) });
  const replies = await Promise.all([avatarRoute(request()), avatarRoute(request())]);
  assert.deepEqual(replies.map((reply) => reply.status), [200, 200]);
  assert.equal(updates.length, 3, "the request that loses the comparison retries from the current path");

  const winner = tables.creator_profiles[0].avatar_path;
  assert.equal(winner, updates.at(-1).patch.avatar_path);
  const objects = [old, ...uploads.map((upload) => upload.path)];
  assert.equal(new Set(objects).size, 3);
  assert.deepEqual(objects.filter((path) => !removed.includes(`avatars:${path}`)), [winner]);
});

test("a rejected avatar update leaves the previous photo referenced and removes only the upload", async (t) => {
  reset();
  t.mock.method(console, "error", () => {});
  const old = `${PUBLIC}/aaaaaaaaaaaaaaaa.webp`;
  tables.creator_profiles[0].avatar_path = old;
  updateError = { code: "23514" };
  const reply = await avatarRoute({ json: async () => ({ image: url("webp", webp()) }) });
  assert.equal(reply.status, 500);
  assert.equal(tables.creator_profiles[0].avatar_path, old);
  assert.deepEqual(removed, [`avatars:${uploads[0].path}`]);
});

test("an unknown avatar update outcome preserves both paths for safe recovery", async (t) => {
  reset();
  t.mock.method(console, "error", () => {});
  const old = `${PUBLIC}/aaaaaaaaaaaaaaaa.webp`;
  tables.creator_profiles[0].avatar_path = old;
  updateError = { code: "", committed: true };
  const reply = await avatarRoute({ json: async () => ({ image: url("webp", webp()) }) });
  assert.equal(reply.status, 500);
  assert.equal(uploads.length, 1);
  assert.equal(tables.creator_profiles[0].avatar_path, uploads[0].path);
  assert.deepEqual(removed, []);
});

test("the profile page is public, noindex and not in the sitemap", () => {
  const paths = fs.readFileSync("lib/supabase/public-paths.ts", "utf8");
  assert.match(paths, /PUBLIC_PREFIXES = \[[^\]]*"\/creators"/);
  const page = fs.readFileSync("app/(app)/creators/[id]/page.tsx", "utf8");
  assert.match(page, /index: false/);
  assert.doesNotMatch(fs.readFileSync("lib/seo/site.ts", "utf8"), /\/creators/);
});
