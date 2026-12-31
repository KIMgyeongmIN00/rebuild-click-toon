/* eslint-disable @typescript-eslint/no-require-imports */
// Two synthetic members on an in-memory database that applies the filters each route asks for.
// Every member route is called as the owner and as another member. No network, R2 or real accounts.
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const policy = require("./sprint-privacy-routes.json");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const WORK = "aaaaaaaa-0000-4000-8000-000000000001";
const HERO = "aaaaaaaa-0000-4000-8000-000000000002";
const POSE = "aaaaaaaa-0000-4000-8000-000000000003";
const FOLDER = "aaaaaaaa-0000-4000-8000-000000000004";
const PHOTO = "aaaaaaaa-0000-4000-8000-000000000005";
const IMAGE = "aaaaaaaa-0000-4000-8000-000000000006";
const STYLE = "aaaaaaaa-0000-4000-8000-000000000008";
const ORDER = "pa_" + "a".repeat(32);
const NEW_WORK = "aaaaaaaa-0000-4000-8000-000000000007";
const MARK = "OWNER-ONLY";
const agreed = { agreements: { age14: true, terms: true, privacy: true, photo: true } };

let user, tables, rpcs, effects;
// The rows each function owns. SQL ownership itself is checked by sprint-privacy-db.cjs (OWN-01).
const RPC = {
  soft_delete_character: ({ p_owner, p_character_id }) => ({ data: p_owner === A && p_character_id === HERO }),
  set_character_visibility: ({ p_owner, p_character_id }) => ({ data: p_owner === A && p_character_id === HERO }),
  // HERO is not shared, so nobody can save it.
  save_shared_character: () => ({ data: false }),
  unsave_character: () => ({ data: false }),
  get_generation_feedback_detail: ({ p_owner }) => ({ data: { state: p_owner === A ? "good" : "not_found", reason: null } }),
  set_generation_feedback_detail: ({ p_owner }) => ({ data: { state: p_owner === A ? "good" : "not_found", reason: null } }),
  offer_generation_feedback: ({ p_owner }) => ({ data: p_owner === A ? true : null }),
  set_photo_pose_feedback: ({ p_owner }) => ({ data: p_owner === A ? "good" : "not_found" }),
  enqueue_quality_retry: ({ p_owner }) => p_owner === A ? { data: NEW_WORK } : { error: { message: "RETRY_NOT_FOUND" } },
  credit_status: () => ({ data: {} }),
  hourly_usage_status: () => ({ data: {} }),
};
function from(table) {
  assert.ok(tables[table], "fixture table " + table);
  const filters = [];
  let write, count = false, max = Infinity;
  const run = () => {
    if (write?.insert) {
      const rows = [write.insert].flat().map((row, n) => ({ id: "new-" + n, created_at: "2026-12-26T00:00:00Z", ...row }));
      tables[table].push(...rows);
      return rows;
    }
    const found = tables[table].filter(row => filters.every(f => f(row)));
    if (write?.update) for (const row of found) Object.assign(row, write.update);
    if (write?.remove) tables[table] = tables[table].filter(row => !found.includes(row));
    return found.slice(0, max);
  };
  const settle = one => { const rows = run(); return { data: one ? rows[0] ?? null : rows, error: null, count: count ? rows.length : null }; };
  const q = {
    select(_columns, options) { count = !!options?.count; return q; },
    eq(k, v) { filters.push(r => (Array.isArray(r[k]) ? `{${r[k].map(x => `"${x}"`).join(",")}}` : r[k]) === v); return q; },
    neq(k, v) { filters.push(r => r[k] !== v); return q; },
    is(k, v) { filters.push(r => (r[k] ?? null) === v); return q; },
    in(k, v) { filters.push(r => v.includes(r[k])); return q; },
    lt(k, v) { filters.push(r => r[k] < v); return q; },
    order() { return q; },
    limit(n) { max = n; return q; },
    insert(rows) { write = { insert: rows }; return q; },
    upsert(rows) { write = { insert: rows }; return q; },
    update(values) { write = { update: values }; return q; },
    delete() { write = { remove: true }; return q; },
    maybeSingle: async () => settle(true),
    single: async () => settle(true),
    then(ok, fail) { return Promise.resolve().then(() => settle(false)).then(ok, fail); },
  };
  return q;
}
const db = { from, rpc(name, args) {
  assert.ok(RPC[name], "fixture function " + name);
  rpcs.push([name, args]);
  const result = { data: null, error: null, ...RPC[name](args) };
  return { maybeSingle: async () => result, single: async () => result, then: (ok, fail) => Promise.resolve(result).then(ok, fail) };
} };
const effect = (name, result) => async (...args) => { effects.push([name, ...args]); return result; };
class Reply extends Response {}
const services = {
  "next/server": { NextResponse: Reply, NextRequest: Request, after() {} },
  "@/lib/supabase/server": { serverSupabase: () => db, RESULT_BUCKET: "results", REF_BUCKET: "refs" },
  "@/lib/supabase/session": { getSessionUser: async () => user },
  "@/lib/storage/images": {
    imageUrl: async (_bucket, file) => file && "/image/" + file,
    imageUrls: async (_bucket, files) => new Map(files.filter(Boolean).map(file => [file, "/image/" + file])),
    uploadImage: effect("upload", { error: null }),
    removeImages: effect("remove", { error: null }),
    downloadImage: effect("download", { data: new Blob(["x"], { type: "image/png" }), error: null }),
    readPrivateImage: async (owner, id) => owner === A && id === IMAGE
      ? new Response(MARK, { headers: { "content-type": "image/webp" } }) : new Response(null, { status: 404 }),
  },
  "@/lib/demo": { isDemoMode: async () => false },
  "@/lib/jobs/demo": { demoQueue: {} },
  "@/lib/jobs/qstash": { qstashConfigured: () => true, makeQstashQueue: () => ({ enqueue: effect("enqueue") }) },
  "@/lib/analytics/server": { trackServer: async () => {} },
  openai: function OpenAI() { effects.push(["openai"]); throw new Error("no model in tests"); },
};
require.extensions[".ts"] = (mod, name) => mod._compile(ts.transpileModule(fs.readFileSync(name, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, name);
const load = Module._load;
Module._load = function (name, ...args) {
  if (Object.hasOwn(services, name)) return services[name];
  return load.call(this, name.startsWith("@/") ? path.resolve(name.slice(2)) : name, ...args);
};
global.fetch = effect("fetch");

test.beforeEach(() => {
  rpcs = [];
  effects = [];
  const at = "2026-12-20T00:00:00Z";
  tables = {
    generations: [{ id: WORK, owner: A, character_id: HERO, kind: "pose", status: "done", result_path: MARK, provider: "openai",
      model: "m", visibility: "private", title: MARK, extra_prompt: MARK, created_at: at, pose: { figures: [] } },
    { id: NEW_WORK, owner: A, character_id: HERO, status: "queued", created_at: at }],
    generation_policy_events: [{ generation_id: WORK, owner: A, root_id: WORK, event_kind: "initial", character_snapshot: {} }],
    generation_characters: [{ generation_id: WORK, character_id: HERO, owner: A, sort: 0 }],
    generation_likes: [{ generation_id: WORK, user_id: A }],
    characters: [{ id: HERO, owner: A, name: MARK, ref_path: "hero/" + MARK, thumb_path: null, deleted_at: null, created_at: at }],
    character_assets: [],
    character_saves: [],
    drawing_styles: [{ id: STYLE, owner: A, name: MARK, paths: ["style/" + MARK + ".png"], created_at: at }],
    pose_collections: [{ id: FOLDER, owner: A, name: MARK, created_at: at }],
    saved_poses: [{ id: POSE, owner: A, name: MARK, scope: "camera", data: {}, tags: [], collection_id: FOLDER, thumb_path: null,
      visibility: "private", result_generation_id: null, created_at: at, deleted_at: null }],
    composition_likes: [{ saved_pose_id: POSE, user_id: A }],
    payment_orders: [{ order_id: ORDER, user_id: A, provider: "payapp", pack_id: MARK, amount: 1, credits: 1, status: "paid", created_at: at }],
    credit_ledger: [{ id: 1, user_id: A, ref: WORK, delta: -1, reason: MARK, created_at: at }],
    wallets: [{ user_id: A, balance: 77 }],
    reference_pose_policy_events: [{ id: PHOTO, owner: A, created_at: at }],
  };
});
async function call(spec, params, body) {
  const [method, route] = spec.split(" ");
  const req = new Request("https://fixture.invalid/", {
    method, ...(body instanceof FormData ? { headers: { origin: "https://fixture.invalid" }, body }
      : { headers: { origin: "https://fixture.invalid", "content-type": "application/json" }, body: body && JSON.stringify(body) }),
  });
  req.nextUrl = new URL(req.url);
  const res = await require("../app/api/" + route + "/route.ts")[method](req, { params: Promise.resolve(params) });
  return { status: res.status, text: await res.text() };
}
const thumb = () => { const bytes = Buffer.alloc(64); bytes.write("RIFF0000WEBP"); return "data:image/webp;base64," + bytes.toString("base64"); };

const sides = () => { const form = new FormData(); for (const kind of ["side", "back"]) form.set(kind, new File(["x"], kind + ".png", { type: "image/png" })); return form; };

const style = () => { const form = new FormData(); form.set("name", "changed"); form.set("keep", MARK); return form; };

// One item of A's: the owner succeeds, another member gets 404 and nothing changes.
const ITEMS = [
  ["GET characters/[id]", { id: HERO }],
  ["PATCH characters/[id]", { id: HERO }, { name: "changed" }],
  ["DELETE characters/[id]", { id: HERO }],
  ["PUT characters/[id]/sharing", { id: HERO }, { shared: true, rights: true }],
  ["POST characters/[id]/adopt-concept", { id: HERO }, { generationId: WORK }],
  ["POST characters/[id]/views", { id: HERO }, sides()],
  ["PATCH drawing-styles/[id]", { id: STYLE }, style()],
  ["DELETE drawing-styles/[id]", { id: STYLE }],
  ["GET generations/[id]", { id: WORK }],
  ["DELETE generations/[id]", { id: WORK }],
  ["GET generations/[id]/feedback", { id: WORK }],
  ["PUT generations/[id]/feedback", { id: WORK }, { rating: "good" }],
  ["POST generations/[id]/feedback", { id: WORK }],
  ["POST generations/[id]/retry", { id: WORK }, { idempotencyKey: "unit" }],
  ["GET generations/[id]/scene", { id: WORK }, undefined, 409], // the fixture has no scene to resume; 409 is for the owner only
  ["PUT generations/[id]/thumb", { id: WORK }, { thumb: thumb() }],
  ["PATCH generations/[id]/title", { id: WORK }, { title: "changed" }],
  ["PATCH generations/[id]/visibility", { id: WORK }, { visibility: "composition" }],
  ["GET payments/payapp/orders/[orderId]", { orderId: ORDER }],
  ["GET private-images/[id]", { id: IMAGE }],
  ["PUT reference-pose/[id]/feedback", { id: PHOTO }, { rating: "good" }],
  ["DELETE saved-poses/[id]", { id: POSE }],
];
// Liking is open to other members, but not for a private work.
const LIKES = [["generations", WORK, "generation_likes"], ["saved-poses", POSE, "composition_likes"]];
// A's lists: another member's answer holds nothing of A's.
const LISTS = ["GET characters", "GET collections", "GET drawing-styles", "GET generations", "GET payments/history", "GET saved-poses",
  "GET usage/history", "GET wallet", "GET wallet/ledger"];
// Only the session decides whose data these touch: they take no item id.
const SESSION_ONLY = ["POST account/delete", "GET hourly-usage", "GET quota", "GET profile", "PATCH profile", "PUT profile/avatar",
  "DELETE profile/avatar", "POST characters", "POST characters/from-concept", "POST collections", "POST drawing-styles", "POST payments/payapp/orders",
  "POST reference-pose", "POST saved-poses/import", "POST survey", "PUT survey", "DELETE survey"];
// Bodies that name another row: the collection is checked below, the characters of a generation in test-beta-quota.cjs.
const BODY = ["POST saved-poses", "POST generate"];

test("OWN-01 every member route is in one ownership group", () => {
  const listed = [...ITEMS.map(([spec]) => spec), ...LISTS, ...SESSION_ONLY, ...BODY];
  assert.deepEqual(listed.sort(), [...policy.memberOwn].sort());
  const likes = LIKES.flatMap(([route]) => [`POST ${route}/[id]/like`, `DELETE ${route}/[id]/like`]);
  const saves = ["POST characters/[id]/save", "DELETE characters/[id]/save"];
  assert.deepEqual([...likes, ...saves].sort(), [...policy.memberInteraction].sort());
});

for (const [spec, params, body, ownerStatus] of ITEMS) {
  test("OWN-01 " + spec + " answers its owner and is not found for another member", async () => {
    user = { id: B, user_metadata: agreed };
    const before = structuredClone(tables);
    const denied = await call(spec, params, body);
    assert.equal(denied.status, 404, denied.text);
    assert.ok(!denied.text.includes(MARK));
    assert.deepEqual(tables, before);
    assert.deepEqual(effects, []);
    for (const [name, args] of rpcs) assert.equal(args.p_owner, B, name);
    user = { id: A, user_metadata: agreed };
    const allowed = await call(spec, params, body);
    if (ownerStatus) assert.equal(allowed.status, ownerStatus, allowed.text);
    else assert.ok(allowed.status >= 200 && allowed.status < 300, allowed.status + " " + allowed.text);
  });
}

for (const spec of LISTS) {
  test("OWN-01 " + spec + " lists only the caller's rows", async () => {
    const holdsA = text => [MARK, WORK, HERO, POSE, FOLDER, ORDER, PHOTO, A, "77"].some(value => text.includes(value));
    user = { id: B, user_metadata: agreed };
    const other = await call(spec, {});
    assert.equal(other.status, 200, other.text);
    assert.ok(!holdsA(other.text), other.text);
    user = { id: A, user_metadata: agreed };
    const own = await call(spec, {});
    assert.equal(own.status, 200, own.text);
    assert.ok(holdsA(own.text), own.text);
  });
}

for (const [route, id, table] of LIKES) {
  test("OWN-01 another member can neither like a private " + route + " nor remove someone's like", async () => {
    user = { id: B, user_metadata: agreed };
    assert.equal((await call(`POST ${route}/[id]/like`, { id })).status, 404);
    assert.equal((await call(`DELETE ${route}/[id]/like`, { id })).status, 200);
    assert.deepEqual(tables[table].map(row => row.user_id), [A]);
  });
}

test("OWN-01 a private character can be neither opened nor saved, and a shared one opens without its owner or paths", async () => {
  user = { id: B, user_metadata: agreed };
  assert.equal((await call("POST characters/[id]/save", { id: HERO })).status, 404);
  assert.equal((await call("DELETE characters/[id]/save", { id: HERO })).status, 200);
  assert.deepEqual(rpcs.filter(([name]) => name.includes("save")).map(([, args]) => args), [{ p_character_id: HERO, p_user: B }, { p_character_id: HERO, p_user: B }]);
  RPC.ensure_creator_profiles = () => ({ data: [{ user_id: A, public_id: "0123456789", nickname: "maker", avatar_path: null }] });
  Object.assign(tables.characters[0], { visibility: "shared", meta: { mainConcept: "c", creationNote: "NOTE" }, share_confirmed_at: "x" });
  tables.character_saves.push({ user_id: B, character_id: HERO });
  for (const spec of ["GET characters/[id]", "GET characters"]) {
    const res = await call(spec, { id: HERO });
    assert.equal(res.status, 200, res.text);
    const body = JSON.parse(res.text), item = body.character ?? body.items[0];
    assert.equal(item.shared.maker.name, "maker");
    assert.equal(item.shared.saved, true);
    assert.match(item.ref_url, new RegExp(`^/api/public-images/character/${HERO}-[0-9a-f]{12}$`));
    for (const secret of [A, "hero/", "NOTE", "share_confirmed_at", WORK]) assert.ok(!res.text.includes(secret), secret);
  }
  // Its maker sees it as their own, and turning sharing on needs the confirmation.
  user = { id: A, user_metadata: agreed };
  assert.equal(JSON.parse((await call("GET characters/[id]", { id: HERO })).text).character.shared, undefined);
  assert.equal((await call("PUT characters/[id]/sharing", { id: HERO }, { shared: true })).status, 400);
  assert.equal((await call("PUT characters/[id]/sharing", { id: HERO }, { shared: false })).status, 200);
});

test("OWN-01 a pose is saved only into the caller's own collection", async () => {
  const body = { name: "pose", scope: "camera", data: { camera: { position: [0, 1.5, 5], target: [0, 1, 0], fov: 40 } }, collectionId: FOLDER };
  user = { id: B, user_metadata: agreed };
  const theirs = await call("POST saved-poses", {}, body);
  const missing = await call("POST saved-poses", {}, { ...body, collectionId: B });
  assert.equal(theirs.status, 400);
  assert.deepEqual(theirs, missing, "the answer does not tell whether the collection exists");
  assert.equal(tables.saved_poses.length, 1);
  assert.equal((await call("POST saved-poses", {}, { ...body, owner: A })).status, 400, "an owner in the body is refused");
  assert.equal((await call("POST saved-poses", {}, { ...body, collectionId: null })).status, 201);
  user = { id: A, user_metadata: agreed };
  assert.equal((await call("POST saved-poses", {}, body)).status, 201);
  assert.deepEqual(tables.saved_poses.slice(1).map(row => [row.owner, row.collection_id]), [[B, null], [A, FOLDER]]);
});

test("OWN-01 another member's concept art cannot become my character's picture", async () => {
  tables.characters.push({ id: B, owner: B, name: "mine", ref_path: "mine/ref.png", deleted_at: null });
  user = { id: B, user_metadata: agreed };
  assert.equal((await call("POST characters/[id]/adopt-concept", { id: B }, { generationId: WORK })).status, 400);
  assert.deepEqual(effects, []);
});

test("CONSENT-01 a photo is not sent without the photo consent, nor after it is withdrawn", async () => {
  process.env.OPENAI_API_KEY = "unit-test";
  for (const photo of [undefined, false, "true"]) {
    user = { id: A, user_metadata: { agreements: { ...agreed.agreements, photo } } };
    const res = await call("POST reference-pose", {}, { image: "x" });
    assert.equal(res.status, 403);
    assert.equal(JSON.parse(res.text).code, "PHOTO_CONSENT_REQUIRED");
  }
  assert.deepEqual([rpcs, effects], [[], []]);
  user = { id: A, user_metadata: agreed };
  assert.notEqual((await call("POST reference-pose", {}, { image: "x" })).status, 403, "with consent the request passes this check");
});
