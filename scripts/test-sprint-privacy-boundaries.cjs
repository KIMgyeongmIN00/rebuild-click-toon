/* eslint-disable @typescript-eslint/no-require-imports */
// Synthetic requests only. No Supabase, R2, worker or analytics network traffic.
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
require.extensions[".ts"] = (mod, name) => mod._compile(ts.transpileModule(fs.readFileSync(name, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, name);

const id = "11111111-1111-4111-8111-111111111111";
const linked = "22222222-2222-4222-8222-222222222222";
const avatar = "1234567890-1234567890abcdef.webp";
let rows, reads, consentResult;
const after = [];
const db = {
  auth: { admin: { getUserById: async () => consentResult } },
  from(table) {
    let result = rows[table];
    return {
      select() { return this; },
      eq(key, value) { result = result.filter(row => row[key] === value); return this; },
      neq(key, value) { result = result.filter(row => row[key] !== value); return this; },
      is(key, value) { return this.eq(key, value); },
      limit(n) { return { data: result.slice(0, n) }; },
      maybeSingle() { return { data: result[0] }; },
    };
  },
};
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/supabase/server") return { serverSupabase: () => db, RESULT_BUCKET: "results" };
  if (name === "@/lib/storage/images") return { readImage: async () => {
    reads++;
    return new Response("image", { headers: { "content-type": "image/webp", etag: '"v1"' } });
  }};
  if (name === "@/lib/server/creators") return { AVATAR_BUCKET: "avatars" };
  if (name === "next/server") return { NextResponse: Response, after: callback => after.push(callback) };
  return load.call(this, name.startsWith("@/") ? path.resolve(name.slice(2)) : name, ...args);
};
const { GET } = require("../app/api/public-images/[kind]/[id]/route.ts");
const { toPublicEntry, decodeThumb } = require("../lib/server/saved-poses.ts");
const { trackServer } = require("../lib/analytics/server.ts");
const consent = require("../lib/analytics/consent.ts");
const { decodeResultThumb } = require("../lib/server/result-images.ts");

function reset() {
  rows = {
    generations: [{ id, owner: "A", visibility: "private", status: "done", result_path: "fixture.png" }],
    saved_poses: [{ id: linked, owner: "A", deleted_at: null, visibility: "with_image", result_generation_id: id, thumb_path: "fixture.webp" }],
    creator_profiles: [{ public_id: "1234567890", avatar_path: avatar.replace("-", "/") }],
  };
  reads = 0;
  after.length = 0;
}

const changes = [
  ["result", id, "unlink", () => { rows.saved_poses[0].visibility = "composition"; }],
  ["result", id, "delete", () => { rows.generations = []; }],
  ["saved", linked, "hide", () => { rows.saved_poses[0].visibility = "private"; }],
  ["saved", linked, "delete", () => { rows.saved_poses[0].deleted_at = "2026-12-18"; }],
  ["avatar", avatar, "replace", () => { rows.creator_profiles[0].avatar_path = "replacement"; }],
];
for (const [kind, imageId, transition, revoke] of changes) {
  test("IMG-01 " + kind + " " + transition + " blocks cached body and 304", async t => {
    reset();
    const oldCache = globalThis.caches;
    t.after(() => { globalThis.caches = oldCache; });
    let now = 0;
    const cache = new Map();
    globalThis.caches = { default: {
      async put(key, res) { cache.set(key.url, { res, expires: now + Number(/s-maxage=(\d+)/.exec(res.headers.get("cache-control"))[1]) }); },
      async match(key) { const entry = cache.get(key.url); if (entry && now < entry.expires) return entry.res.clone(); },
    }};
    const get = (conditional = false) => GET(new Request("https://fixture.invalid/image", {
      headers: conditional ? { "if-none-match": '"v1"' } : {},
    }), { params: Promise.resolve({ kind, id: imageId }) });
    const first = await get();
    assert.equal(first.status, 200);
    for (const fn of after.splice(0)) await fn();
    assert.equal(cache.size, 1);
    assert.equal((await get(true)).status, 304);
    assert.equal(reads, 1);
    revoke();
    for (now of [1, 299, 300, 3599, 3600, 3660]) {
      for (const conditional of [false, true]) {
        const res = await get(conditional);
        assert.equal(res.status, 404, String(now));
        assert.equal(res.headers.get("cache-control"), "private, no-store");
        assert.equal(res.headers.get("etag"), null);
      }
    }
    assert.equal(reads, 1);
    assert.equal(first.headers.get("cache-control"), "private, max-age=300, must-revalidate");
  });
}

test("IMG-01 private image sharing requires the saved pose to have the same owner", async () => {
  reset();
  rows.saved_poses[0].owner = "B";
  const result = await GET(new Request("https://fixture.invalid/image"), { params: { kind: "result", id } });
  assert.equal(result.status, 404);
  assert.equal(reads, 0);
});

test("DATA-01 composition-only saved pose excludes internal references and private instructions", () => {
  reset();
  const item = toPublicEntry({ ...rows.saved_poses[0], collection_id: "privateCollection", visibility: "composition",
    scope: "scene", data: { figures: [{ id: "figure", extra_prompt: "privatePrompt" }], extra_prompt: "privatePrompt", owner: "privateOwner" } });
  assert.equal(item.figures[0].id, "figure");
  const legacy = toPublicEntry({ ...rows.saved_poses[0], scope: "scene", data: { figures: [{ id: "legacy" }], settings: {} } });
  assert.equal(legacy.figures[0].id, "legacy");
  assert.doesNotMatch(JSON.stringify(item), new RegExp(id + "|private(Collection|Prompt|Owner)"));
});

test("DATA-01 optional analytics rechecks account consent and fails closed on lookup errors", async t => {
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  process.env.NEXT_PUBLIC_ANALYTICS_ENABLED = "true";
  process.env.NEXT_PUBLIC_MIXPANEL_TOKEN = "unit-test";
  let sent = 0;
  global.fetch = async () => { sent++; return Response.json({ status: 1 }); };
  for (const [allowed, count] of [[true, 1], [false, 1], [null, 1], [undefined, 1], [true, 2]]) {
    consentResult = allowed === null ? { data: { user: null }, error: {} } : { data: { user: { user_metadata: { analytics_consent: allowed } } } };
    await trackServer("quota_limit_reached", { kind: "pose" }, { userId: "A", eventKey: "fixture" });
    assert.equal(sent, count);
  }
});

test("DATA-01 revocation survives failed local storage writes during this visit", t => {
  global.window = { localStorage: { getItem: () => "granted", setItem() { throw Error(); } }, dispatchEvent() {} };
  t.after(() => { delete global.window; });
  assert.equal(consent.analyticsConsented(), true);
  consent.writeConsent("denied");
  assert.equal(consent.analyticsConsented(), false);
});

test("LIMIT-01 thumbnail byte bounds include the limit but exclude the next byte", () => {
  for (const [decode, cap] of [[decodeThumb, 400 * 1024], [decodeResultThumb, 120 * 1024]]) {
    for (const size of [cap - 1, cap, cap + 1]) {
      const bytes = Buffer.alloc(size);
      bytes.write("RIFF0000WEBP");
      assert.equal(!!decode("data:image/webp;base64," + bytes.toString("base64")), size <= cap);
    }
  }
});
