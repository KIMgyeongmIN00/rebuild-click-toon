/* eslint-disable @typescript-eslint/no-require-imports */
// Account deletion commits account data before physical object cleanup.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText, filename);

const ME = "user-1";
const { createImageStore } = require("./fake-image-store.cjs");
let user;
let rows;
let calls;
let failDelete;
let activePass;
let failBucket;
let store;
// R2 holds the account files; "bucket:path" is the logical path in image_object_map.
const filesFor = (bucket, path) => store.live().filter((key) => key.startsWith(`${bucket}:${path}/`));
const client = {
  rpc: (name, args) => {
    const owned = store.rpc(name, args);
    if (owned) return owned;
    assert.equal(name, "delete_account_v2");
    assert.equal(args.p_owner, ME);
    calls.push(["db", args.p_accept_loss]);
    if (failDelete) return Promise.resolve({ data: null, error: { code: "23503" } });
    if (activePass && !args.p_accept_loss) return Promise.resolve({ data: "active_pass", error: null });
    rows.push(
      { id: 1, bucket: "results", object_path: "char-a/old.png", is_folder: false },
      { id: 2, bucket: "renders", object_path: "char-a", is_folder: true },
      { id: 3, bucket: "refs", object_path: "ref-a", is_folder: true },
      { id: 4, bucket: "avatars", object_path: "0a1b2c3d4e", is_folder: true },
    );
    user = null;
    return Promise.resolve({ data: "deleted", error: null });
  },
  from: (table) => {
    if (table === "image_object_map") return store.from();
    assert.equal(table, "account_object_cleanup");
    let folders;
    const query = {
      select: () => query,
      lte: () => query,
      order: () => query,
      eq: (_column, value) => { folders = value; return query; },
      limit: async (limit) => ({ data: rows.filter((row) => row.is_folder === folders).slice(0, limit), error: null }),
      delete: () => ({ in: async (_column, ids) => { rows = rows.filter((row) => !ids.includes(row.id)); return { error: null }; } }),
      update: () => ({ in: async (_column, ids) => { calls.push(["retry", ...ids]); return { error: null }; } }),
    };
    return query;
  },
};

const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/ui/friendly-error" || name === "@/lib/server/log") return require(require("node:path").join(__dirname, "..", `${name.slice(2)}.ts`));
  if (name === "next/server") return { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return { serverSupabase: () => client };
  if (name === "@opennextjs/cloudflare") return { getCloudflareContext: () => store.cloudflare };
  if (name === "@/lib/storage/images") return require("../lib/storage/images.ts");
  return load.call(this, name, ...args);
};

const { POST } = require("../app/api/account/delete/route.ts");
const { reapAccountObjects } = require("../lib/server/account-object-cleanup.ts");
const req = (patch) => ({ json: async () => ({ confirm: "탈퇴", ...patch }) });

function seed() {
  user = { id: ME };
  rows = [];
  calls = [];
  failDelete = false;
  activePass = false;
  failBucket = null;
  store = createImageStore();
  // The DB commit must precede any physical deletion.
  store.failR2Delete = (key) => {
    assert.equal(user, null, "DB commit must precede storage deletion");
    return failBucket !== null && key.startsWith(`${failBucket}/`);
  };
  for (const [bucket, path] of [
    ["results", "char-a/old.png"], ["renders", "char-a/p1.png"], ["refs", "ref-a/ref.png"],
    ["results", "char-b/other.png"], ["avatars", "0a1b2c3d4e/0011223344556677.webp"],
  ]) store.seed(bucket, path);
}
const live = () => store.live();

test("DB deletion commits before cleanup and another member's objects survive", async () => {
  seed();
  assert.deepEqual(await POST(req()), { body: { ok: true }, status: 200 });
  assert.deepEqual(calls, [["db", false]]);
  assert.equal(user, null);
  assert.equal(live().length, 5);
  store.seed("renders", "char-a/in-flight.png");
  await reapAccountObjects();
  assert.deepEqual(live(), ["results:char-b/other.png"]);
  assert.deepEqual(rows, []);
  // Deleted rows stay as tombstones, so a stale link can never serve the object again.
  assert.equal(store.row("renders", "char-a/p1.png").copy_state, "deleted");
  assert.equal(store.row("renders", "char-a/in-flight.png").r2_key, null);
  assert.equal(store.objects.size, 1, "only another member's R2 object is left");
});

test("a failed DB delete leaves the old account and all files available", async () => {
  seed();
  failDelete = true;
  assert.equal((await POST(req())).status, 500);
  await reapAccountObjects();
  assert.deepEqual(calls, [["db", false]]);
  assert.equal(user.id, ME);
  assert.equal(live().length, 5);
});

test("a storage failure leaves durable retry work after the user is gone", async () => {
  seed();
  await POST(req());
  failBucket = "avatars";
  await reapAccountObjects();
  assert.equal(user, null);
  // The row is tombstoned (never served) but keeps its R2 key so the retry can delete the object.
  const avatar = store.row("avatars", "0a1b2c3d4e/0011223344556677.webp");
  assert.equal(avatar.copy_state, "deleted");
  assert.ok(store.objects.has(avatar.r2_key));
  assert.deepEqual(live(), ["results:char-b/other.png"]);
  assert.deepEqual(rows.map((row) => row.bucket), ["avatars"]);
  assert.deepEqual(calls.at(-1), ["retry", 4]);
  failBucket = null;
  await reapAccountObjects();
  assert.deepEqual(rows, []);
  assert.equal(avatar.r2_key, null);
  assert.equal(store.objects.size, 1);
  assert.deepEqual(live(), ["results:char-b/other.png"]);
});

test("full folder batches stay queued and resume on the next sweep", async () => {
  seed();
  await POST(req());
  for (let i = 0; i < 220; i++) store.seed("renders", `char-a/late-${i}.webp`);
  await reapAccountObjects();
  assert.equal(filesFor("renders", "char-a").length, 121);
  assert.equal(rows.length, 1);
  await reapAccountObjects();
  assert.equal(filesFor("renders", "char-a").length, 21);
  await reapAccountObjects();
  assert.equal(filesFor("renders", "char-a").length, 0);
  assert.deepEqual(rows, []);
});

test("confirmation and paid-pass consent are required server-side", async () => {
  seed();
  assert.equal((await POST(req({ confirm: "no" }))).status, 400);
  assert.equal((await POST(req({ user_id: "other" }))).status, 400);
  assert.deepEqual(calls, []);
  activePass = true;
  assert.equal((await POST(req())).body.code, "ACTIVE_PASS");
  assert.equal(user.id, ME);
  assert.equal((await POST(req({ acceptLoss: true }))).status, 200);
  assert.equal((await POST(req())).status, 401);
});
