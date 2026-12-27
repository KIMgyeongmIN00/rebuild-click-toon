/* eslint-disable @typescript-eslint/no-require-imports */
// The daily character registration limit and the administrator's policy changes, at the route level.
// The counting itself: supabase/bootstrap/0031_service_policy_verify.sql. node --test scripts/test-character-limit.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const root = path.join(__dirname, "..");
let user, answers, log;
const db = {
  rpc: async (name, args) => { log.push([name, args]); return answers[name] ?? { data: null, error: null }; },
  from: (table) => ({ insert: (row) => { log.push([`insert ${table}`, row]); const result = answers[`insert ${table}`] ?? { data: { id: "c1" }, error: null }; return { select: () => ({ single: async () => result }), then: (resolve) => resolve(result) }; } }),
};
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "nanoid") return { nanoid: () => "prefix" };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return { REF_BUCKET: "refs", serverSupabase: () => db };
  if (name === "@/lib/storage/images") return { imageUrls: async () => new Map(), uploadImage: async (_bucket, file) => { log.push(["upload", file]); return answers.upload ?? { error: null }; } };
  if (name === "@/lib/legal/agreements") return { hasRequiredAgreements: () => true };
  if (name === "@/lib/server/log") return { logFailure: () => {} };
  if (name.startsWith("@/")) return load.call(this, path.join(root, name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};
const characters = require("../app/api/characters/route.ts");
const policy = require("../app/api/admin/policy/route.ts");

const example = (name) => new File([fs.readFileSync(path.join(root, "public/examples", name))], "x.jpg", { type: "image/jpeg" });
const own = new File(["my drawing"], "x.png", { type: "image/png" });
async function register(files, meta = {}) {
  log = [];
  const form = new FormData();
  for (const [kind, file] of files) form.append(kind, file);
  form.set("name", "이름");
  form.set("meta", JSON.stringify({ mainConcept: "컨셉", proportions: {}, tags: [], ...meta }));
  const response = await characters.POST({ formData: async () => form });
  return { status: response.status, body: await response.json(), names: log.map(([name]) => name) };
}
test.beforeEach(() => { user = { id: "member" }; answers = { reserve_character_registration: { data: "2026-12-27T00:00:00Z", error: null } }; });

test("a registration is counted before anything is stored, and a full day stores nothing", async () => {
  const ok = await register([["front", own]]);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.names.slice(0, 2), ["reserve_character_registration", "upload"]);
  assert.ok(!ok.names.includes("release_character_registration"));
  assert.deepEqual(log[0][1], { p_owner: "member" });
  answers.reserve_character_registration = { data: null, error: { message: "DAILY_CHARACTER_LIMIT" } };
  const full = await register([["front", own]]);
  assert.equal(full.status, 429);
  assert.equal(full.body.code, "DAILY_CHARACTER_LIMIT");
  assert.deepEqual(full.names, ["reserve_character_registration"]);
});

test("a registration that fails is given back once; one that exists is not", async () => {
  answers.upload = { error: { message: "storage down" } };
  const lost = await register([["front", own]]);
  assert.equal(lost.status, 500);
  assert.deepEqual(log.at(-1), ["release_character_registration", { p_owner: "member", p_started_at: "2026-12-27T00:00:00Z" }]);
  delete answers.upload;
  answers["insert characters"] = { data: null, error: { message: "db down" } };
  assert.equal((await register([["front", own]])).names.at(-1), "release_character_registration");
  delete answers["insert characters"];
  answers["insert character_assets"] = { error: { message: "late failure" } };
  assert.ok(!(await register([["front", own]])).names.includes("release_character_registration"));
});

test("invalid input and an unreadable limit store nothing", async () => {
  assert.deepEqual((await register([["front", new File(["x"], "x.gif", { type: "image/gif" })]])).names, []);
  answers.reserve_character_registration = { data: null, error: { message: "connection" } };
  const down = await register([["front", own]]);
  assert.equal(down.status, 500);
  assert.deepEqual(down.names, ["reserve_character_registration"]);
});

test("only an untouched example file is free: a tag, a name or an extra image is not enough", async () => {
  for (const name of fs.readdirSync(path.join(root, "public/examples")).filter((file) => file.endsWith(".jpg")))
    assert.ok(!(await register([["front", example(name)]])).names.includes("reserve_character_registration"), `${name}: update lib/characters/example-files.ts`);
  assert.ok((await register([["front", own]], { tags: ["예시"] })).names.includes("reserve_character_registration"));
  assert.ok((await register([["front", example("kai.jpg")], ["extra", own]])).names.includes("reserve_character_registration"));
  assert.ok((await register([["front", example("kai.jpg")], ["side", own]])).names.includes("reserve_character_registration"));
});

test("only an administrator changes a policy, and the database's refusals reach the screen", async () => {
  const change = async (body) => { log = []; const response = await policy.POST({ json: async () => body }); return response.status; };
  const body = { key: "photo_hourly_limit", from: 3, to: 4 };
  for (const visitor of [null, { id: "m" }, { id: "m", user_metadata: { role: "clicktoon_admin" }, role: "clicktoon_admin" }]) {
    user = visitor;
    assert.equal(await change(body), 404);
    assert.equal(log.length, 0);
  }
  user = { id: "boss", app_metadata: { role: "clicktoon_admin" } };
  assert.equal(await change(body), 200);
  assert.deepEqual(log, [["change_service_policy", { p_admin: "boss", p_key: "photo_hourly_limit", p_from: 3, p_to: 4 }]]);
  for (const bad of [null, { ...body, to: 1.5 }, { ...body, to: -1 }, { ...body, to: "4" }, { ...body, p_admin: "other" }]) {
    assert.equal(await change(bad), 400);
    assert.equal(log.length, 0);
  }
  for (const [error, status] of [[{ message: "POLICY_CHANGED" }, 409], [{ message: "x", code: "23514" }, 400], [{ message: "INVALID_POLICY" }, 400], [{ message: "down" }, 503]]) {
    answers.change_service_policy = { error };
    assert.equal(await change(body), status);
  }
});
