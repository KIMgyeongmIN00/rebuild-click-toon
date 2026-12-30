/* eslint-disable @typescript-eslint/no-require-imports */
// 캐릭터 만들기: the choice rules, the prompts and image order, the enqueue route, and characters that
// wait for their picture. Storage, the database and the provider are fakes. node --test scripts/test-character-creation.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const root = path.join(__dirname, "..");
let log, rows, rpc, sent;
const user = { id: "member" };
/** Answers a chain from `rows[table]`; records writes. */
function table(name) {
  const calls = [];
  const answer = () => { const value = rows[name]; return typeof value === "function" ? value(calls) : value ?? { data: null, error: null }; };
  const chain = new Proxy({}, { get: (_, method) => {
    if (method === "then") return (resolve) => resolve(answer());
    return (...args) => { calls.push([method, ...args]); if (["insert", "update"].includes(method)) log.push([`${method} ${name}`, args[0]]); return ["single", "maybeSingle"].includes(method) ? Promise.resolve(answer()) : chain; };
  } });
  return chain;
}
const db = { from: table, rpc: async (name, args) => { log.push([name, args]); return rpc[name] ?? { data: null, error: null }; } };
class FakeOpenAI {
  constructor() {
    const reply = (kind) => async (body) => { sent.push({ kind, body }); return { data: [{ b64_json: "cG5n" }] }; };
    this.images = { edit: reply("edit"), generate: reply("generate") };
  }
}
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "nanoid") return { nanoid: () => "prefix" };
  if (name === "openai") return { __esModule: true, default: FakeOpenAI, toFile: async (_bytes, filename) => filename };
  if (name === "next/server") return { ...load.call(this, name, ...args), after: () => {} };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return { REF_BUCKET: "refs", RESULT_BUCKET: "results", serverSupabase: () => db };
  if (name === "@/lib/storage/images") return {
    uploadImage: async (_bucket, file) => { log.push(["upload", file]); return { error: null }; },
    downloadImage: async () => ({ data: new Blob(["png"], { type: "image/png" }), error: null }),
    removeImages: async (_bucket, files) => { log.push(["remove", files]); return { error: null }; },
  };
  if (name === "@/lib/legal/agreements") return { hasRequiredAgreements: () => true };
  if (name === "@/lib/analytics/server") return { trackServer: () => {} };
  if (name === "@/lib/demo") return { isDemoMode: async () => false };
  if (name === "@/lib/jobs/demo") return { demoQueue: {} };
  if (name === "@/lib/jobs/qstash") return { qstashConfigured: () => true, makeQstashQueue: () => ({}) };
  if (name === "@/lib/jobs/dispatch") return { dispatchGeneration: async () => true };
  if (name === "@/lib/server/log") return { logFailure: (scope) => log.push(["failure", scope]) };
  if (name.startsWith("@/")) return load.call(this, path.join(root, name.slice(2)), ...args);
  return load.call(this, name, ...args);
};
const c = require("../lib/characters/creation.ts");
const { characterMetaSchema, CREATION_KEYS } = require("../types/character.ts");
const { buildPrompt } = require("../lib/providers/prompt.ts");
const { openaiAdapter } = require("../lib/providers/openai.ts");
const { viewOf, characterViews } = require("../lib/generation/character-views.ts");
const { settleDrafts } = require("../lib/server/character-drafts.ts");
const { conceptJobOf } = require("../lib/characters/concept-job.ts");
const { DEFAULT_POSE } = require("../types/pose.ts");
const fromConcept = require("../app/api/characters/from-concept/route.ts");
const views = require("../app/api/characters/[id]/views/route.ts");

test.beforeEach(() => { log = []; sent = []; rows = {}; rpc = {}; });
const pickAll = (pairs) => pairs.reduce((creation, [key, value]) => c.toggle(creation, key, value), {});
const KNIGHT = [["gender", "남성"], ["age", "20대"], ["build", "탄탄함"], ["genre", "판타지"], ["job", "기사"], ["hair", "짧음"], ["hairColor", "은색"], ["face", "흉터"], ["outfit", "판금 갑옷"], ["props", "장검"], ["mood", "차가운"]];

test("ten genres each bring their own jobs, clothes and props", () => {
  assert.equal(c.GENRES.length, 10);
  for (const { label, jobs, outfits, props } of c.GENRES) {
    assert.ok(jobs.length >= 6 && outfits.length >= 4 && props.length >= 5, label);
    assert.deepEqual(outfits.flatMap((outfit) => outfit.jobs ?? []).filter((job) => !jobs.includes(job)), [], label);
    for (const list of [jobs, props, outfits.map((outfit) => outfit.label)]) assert.equal(new Set(list).size, list.length, label);
  }
  assert.deepEqual(Object.keys(c.GROUPS).sort(), [...CREATION_KEYS].sort());
  assert.deepEqual(c.STEPS.flatMap(({ groups }) => groups).sort(), [...CREATION_KEYS].sort());
});

test("changing the genre replaces every job and outfit suggestion and keeps typed values", () => {
  let creation = c.setCustom(pickAll(KNIGHT), "props", "용의 비늘");
  const before = c.optionsOf("job", creation), clothes = c.optionsOf("outfit", creation);
  creation = c.toggle(creation, "genre", "오피스");
  assert.equal(creation.job, undefined);
  assert.equal(creation.outfit, undefined);
  assert.deepEqual(creation.props, { picks: [], custom: ["용의 비늘"] });
  assert.deepEqual(c.optionsOf("job", creation).filter((job) => before.includes(job)), ["직업 없음"]);
  assert.deepEqual(c.optionsOf("outfit", creation).filter((outfit) => clothes.includes(outfit)), []);
  assert.equal(creation.gender.picks[0], "남성");
  const typed = c.setDetail(c.setCustom(c.toggle({}, "genre", "판타지"), "job", "조련사"), "job", "용과 함께");
  assert.deepEqual(c.toggle(typed, "genre", "SF").job, { picks: [], custom: ["조련사"], detail: "용과 함께" });
  assert.equal(c.optionsOf("outfit", c.toggle(creation, "job", "개발자"))[0], "캐주얼 출근복", "the job's outfit comes first");
});

test("기타 replaces a single answer, adds to a multiple one, and is removed when emptied", () => {
  let one = c.setCustom(c.toggle({}, "job", "기사"), "job", "  드래곤   조련사 ");
  assert.deepEqual(one.job, { picks: [], custom: ["드래곤 조련사"] });
  one = c.setDetail(one, "job", "x".repeat(200));
  assert.equal(one.job.detail.length, c.DETAIL_MAX);
  assert.equal(c.setCustom(one, "job", "", "드래곤 조련사").job, undefined, "the detail goes with its answer");
  let many = c.setCustom(c.setCustom(c.toggle({}, "face", "흉터"), "face", "문신"), "face", "점");
  assert.deepEqual(many.face, { picks: ["흉터"], custom: ["문신", "점"] });
  many = c.setCustom(many, "face", "큰 점", "점");
  assert.deepEqual(many.face.custom, ["문신", "큰 점"]);
  assert.equal(c.setCustom({}, "job", "가".repeat(80)).job.custom[0].length, c.CUSTOM_MAX);
});

test("each step opens on its own condition", () => {
  assert.ok(c.missingOn(0, pickAll([["gender", "여성"]]), "", 0));
  assert.equal(c.missingOn(0, pickAll([["gender", "여성"], ["age", "10대"]]), "", 0), null);
  assert.ok(c.missingOn(1, {}, "", 0) && c.missingOn(2, {}, "", 0) && c.missingOn(3, {}, "", 0) && c.missingOn(4, {}, " ", 0));
  assert.equal(c.missingOn(3, {}, "", 1), null, "a clothing picture is enough");
  assert.equal(c.missingOn(4, {}, "카일", 0), null);
});

test("the longest answers still fit the stored format, and older characters still read", () => {
  let creation = pickAll(KNIGHT);
  for (const key of CREATION_KEYS) for (let i = 0; i < 12; i++) creation = c.setDetail(c.setCustom(creation, key, `${i}`.repeat(30)), key, "가".repeat(100));
  const meta = c.creationMeta(creation, "나".repeat(500));
  assert.ok(characterMetaSchema.safeParse(meta).success);
  assert.ok(characterMetaSchema.safeParse(c.creationMeta({})).success);
  assert.deepEqual(characterMetaSchema.parse({ mainConcept: "옛 캐릭터" }), { mainConcept: "옛 캐릭터", proportions: {}, tags: [] });
  const knight = c.creationMeta(pickAll(KNIGHT));
  assert.equal(knight.gender, "male");
  assert.equal(knight.proportions.build, "athletic");
  assert.match(knight.outfit, /판금 갑옷 \(은빛 전신 갑옷\) \/ 장검/);
});

const image = (n) => ({ buffer: Buffer.alloc(n), mime: "image/png" });
const concept = (input) => openaiAdapter.generateConcept({ apiKey: "fake", characterName: "카일", characterMeta: c.creationMeta(c.setDetail(pickAll(KNIGHT), "job", "왕실 근위대"), "붉은 목도리"), size: { w: 768, h: 1024, aspect: "3:4" }, ...input });

test("choices alone are drawn from text, with every answer and detail in it", async () => {
  await concept({ mode: "create", images: [] });
  const [{ kind, body }] = sent;
  assert.equal(kind, "generate");
  assert.equal(body.image, undefined);
  assert.equal(body.size, "1024x1536");
  assert.equal(body.background, "opaque");
  for (const part of ["남성", "20대", "판타지", "기사 — 왕실 근위대", "은색", "흉터", "판금 갑옷", "장검", "차가운", "붉은 목도리", "Korean webtoon"]) assert.ok(body.prompt.includes(part), part);
});

test("reference pictures are numbered in the order they are sent", async () => {
  await concept({ mode: "create", images: [{ role: "style", image: image(1) }, { role: "outfit", image: image(2) }, { role: "mood", image: image(3) }] });
  const [{ kind, body }] = sent;
  assert.equal(kind, "edit");
  assert.deepEqual(body.image, ["ref1.png", "ref2.png", "ref3.png"]);
  assert.match(body.prompt, /\[IMAGE 1\] is a DRAWING STYLE[\s\S]*\[IMAGE 2\] is a CLOTHING[\s\S]*follow the image[\s\S]*\[IMAGE 3\] is a MOOD/);
  assert.doesNotMatch(body.prompt, /Korean webtoon/, "the member's style replaces the default one");
});

test("side and back share one landscape sheet drawn from the front", async () => {
  await concept({ mode: "views", referenceImage: image(1) });
  assert.equal(sent[0].body.size, "1536x1024");
  assert.equal(sent[0].body.background, "opaque");
  assert.match(sent[0].body.prompt, /left half a full side view[\s\S]*right half a full back view/);
  await assert.rejects(concept({ mode: "views" }), /reference image missing/);
});

test("a scene from behind adds the back picture last, and the number matches", () => {
  const person = { name: "카일", meta: { mainConcept: "기사", proportions: {}, tags: [] } };
  const figure = { characterIndex: 0, descriptor: "in the center" };
  const args = [[person], [figure], DEFAULT_POSE, undefined];
  assert.equal(buildPrompt(...args), buildPrompt(...args, false, null, null, false, []), "nothing changes without one");
  assert.match(buildPrompt(...args, false, null, null, false, [{ characterIndex: 0, view: "back" }]), /\[IMAGE 3\] shows the SAME character as \[IMAGE 1\]/);
  assert.match(buildPrompt(...args, true, null, null, true, [{ characterIndex: 0, view: "back" }]), /\[IMAGE 5\] shows the SAME character/);
});

test("the picture follows the camera; a front view or a missing picture adds nothing", async () => {
  assert.deepEqual(["front", "front_3q_to_image_left", "profile_to_image_right", "back_3q_to_image_left", "back", "unclear"].map(viewOf), [null, null, null, "back", "back", null]);
  const figure = { ...DEFAULT_POSE.figures[0], characterId: "a", ultimateRigPose: undefined, position: [0, 0, 0] };
  const seen = (rotationY) => ({ ...DEFAULT_POSE, camera: { ...DEFAULT_POSE.camera, position: [0, 1, 5], target: [0, 1, 0] }, figures: [{ ...figure, rotationY }] });
  rows.character_assets = { data: [{ character_id: "a", kind: "back", path: "p/back-new.png" }, { character_id: "a", kind: "back", path: "p/back-old.png" }], error: null };
  assert.deepEqual(await characterViews(db, "member", seen(Math.PI), ["a"]), [{ characterIndex: 0, view: "back", path: "p/back-new.png" }]);
  assert.deepEqual(await characterViews(db, "member", seen(0), ["a"]), []);
  assert.deepEqual(await characterViews(db, "member", seen(Math.PI / 2), ["a"]), []);
  const both = { ...seen(0), figures: [...seen(0).figures, ...seen(Math.PI).figures] };
  assert.deepEqual(await characterViews(db, "member", both, ["a"]), []);
});

const png = (name) => new File([name], `${name}.png`, { type: "image/png" });
async function enqueue(fields, files = []) {
  log = [];
  const form = new FormData();
  for (const [key, value] of Object.entries({ name: "카일", meta: JSON.stringify(c.creationMeta(pickAll(KNIGHT))), ...fields })) form.set(key, value);
  for (const [key, file] of files) form.append(key, file);
  const response = await fromConcept.POST({ formData: async () => form, nextUrl: { origin: "http://localhost" } });
  return { status: response.status, body: await response.json(), job: log.find(([name]) => name === "enqueue_metered_generation")?.[1], uploads: log.filter(([name]) => name === "upload").map(([, file]) => file), character: log.find(([name]) => name === "insert characters")?.[1] };
}

test("a character from choices waits without a picture and stores what the job needs", async () => {
  rows.characters = { data: { id: "c1" }, error: null };
  rpc.enqueue_metered_generation = { data: "g1", error: null };
  const made = await enqueue({ mode: "create" }, [["style", png("a")], ["outfit", png("b")]]);
  assert.equal(made.status, 202);
  assert.equal(made.character.ref_path, "prefix/pending");
  assert.deepEqual(made.uploads, ["prefix/style-0.png", "prefix/outfit-1.png"]);
  assert.deepEqual(conceptJobOf(made.job.p_pose), { mode: "create", images: [{ role: "style", path: "prefix/style-0.png" }, { role: "outfit", path: "prefix/outfit-1.png" }] });
  assert.equal(made.job.p_kind, "concept");
  assert.equal(made.job.p_unlimited, false, "the database decides the charge");
  const front = await enqueue({ mode: "views" }, [["file", png("f")]]);
  assert.equal(front.character.ref_path, "prefix/front.png");
  assert.deepEqual(conceptJobOf(front.job.p_pose), { mode: "views", images: [] });
  const old = await enqueue({}, [["file", png("f")]]);
  assert.deepEqual(old.job.p_pose, {}, "a page opened before the release keeps working");
});

test("bad requests store nothing, and a refused charge removes the files it stored", async () => {
  for (const [fields, files] of [[{ mode: "other" }, []], [{ mode: "views" }, []], [{}, []], [{ mode: "create", name: " " }, []],
    [{ mode: "create" }, Array.from({ length: 4 }, () => ["style", png("s")])], [{ mode: "create" }, [["mood", new File(["x"], "x.gif", { type: "image/gif" })]]]]) {
    const refused = await enqueue(fields, files);
    assert.equal(refused.status, 400);
    assert.deepEqual(log, []);
  }
  rows.characters = { data: [{ id: "c1" }], error: null };
  rows.characters = (calls) => calls.some(([name]) => name === "delete") ? { data: [{ id: "c1" }], error: null } : { data: { id: "c1" }, error: null };
  rpc.enqueue_metered_generation = { data: null, error: { message: "INSUFFICIENT_CREDITS" } };
  const poor = await enqueue({ mode: "create" }, [["style", png("a")]]);
  assert.equal(poor.status, 402);
  assert.deepEqual(log.find(([name]) => name === "remove")[1], ["prefix/style-0.png"]);
});

test("a waiting character gets its picture, leaves when its job failed, and stays while drawing", async () => {
  const draft = { id: "c1", ref_path: "p/pending", created_at: new Date().toISOString() };
  const settle = async (job, row = draft) => { log = []; rows.generations = { data: job, error: null }; rows.characters = { data: [{ id: "c1" }], error: null }; return settleDrafts(db, "member", [row]); };
  assert.equal((await settle({ id: "12345678-x", status: "done", result_path: "r" }))[0].ref_path, "p/concept-12345678-prefix.png");
  assert.deepEqual(await settle({ id: "g", status: "processing", result_path: null }), [draft]);
  assert.deepEqual(await settle({ id: "g", status: "failed", result_path: null }), []);
  assert.deepEqual(log, [["soft_delete_character", { p_character_id: "c1", p_owner: "member" }]]);
  assert.deepEqual(await settle(null), [draft], "a request still being accepted");
  assert.deepEqual(await settle(null, { ...draft, created_at: "2026-01-01T00:00:00Z" }), []);
  const ready = { id: "c2", ref_path: "p/front.png" };
  assert.deepEqual(await settle({ status: "failed" }, ready), [ready], "a character with a picture is never touched");
  rows.generations = { data: null, error: { message: "down" } };
  assert.deepEqual(await settleDrafts(db, "member", [draft]), [draft]);
});

test("confirmed side and back pictures attach only to the member's finished character", async () => {
  const attach = async (files) => { log = []; const form = new FormData(); for (const [key, file] of files) form.set(key, file); return (await views.POST({ formData: async () => form }, { params: Promise.resolve({ id: "c1" }) })).status; };
  const both = [["side", png("s")], ["back", png("b")]];
  assert.equal(await attach(both), 404);
  rows.characters = { data: { id: "c1", ref_path: "p/pending" }, error: null };
  assert.equal(await attach(both), 404);
  rows.characters = { data: { id: "c1", ref_path: "p/front.png" }, error: null };
  assert.equal(await attach([both[0]]), 400);
  assert.equal(await attach(both), 200);
  assert.deepEqual(log.at(-1)[1].map(({ kind, owner, path }) => [kind, owner, path]), [["side", "member", "p/side-prefix.png"], ["back", "member", "p/back-prefix.png"]]);
});
