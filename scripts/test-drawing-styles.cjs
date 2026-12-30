/* eslint-disable @typescript-eslint/no-require-imports */
// 내 그림체: the routes, what a generation sends to the model, and what a public work tells others.
// Storage, the database and the provider are fakes. node --test scripts/test-drawing-styles.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const root = path.join(__dirname, "..");
const STYLE = "aaaaaaaa-0000-4000-8000-000000000001";
let log, found, made, updated, uploadFails, sent, counter = 0;
let agreed = true;
const row = { id: STYLE, name: "내 웹툰", paths: ["style-x/one.png", "style-x/two.png"], created_at: "2026-12-30T00:00:00Z" };
function table(name) {
  let write = false;
  const answer = () => write ? updated : found;
  const chain = new Proxy({}, { get: (_, method) => {
    if (method === "then") return (resolve) => resolve(answer());
    return (...args) => { log.push([`${name}.${method}`, ...args]); if (["update", "delete"].includes(method)) write = true; return method === "maybeSingle" ? Promise.resolve(answer()) : chain; };
  } });
  return chain;
}
const db = { from: table, rpc: async (name, args) => { log.push([name, args]); return made; } };
class FakeOpenAI { constructor() { this.images = { edit: async (body) => { sent.push(body); return { data: [{ b64_json: "cG5n" }] }; } }; } }
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "nanoid") return { nanoid: () => `n${counter++}` };
  if (name === "openai") return { __esModule: true, default: FakeOpenAI, toFile: async (_bytes, filename) => filename };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => ({ id: "member", user_metadata: {} }) };
  if (name === "@/lib/supabase/server") return { REF_BUCKET: "refs", RESULT_BUCKET: "results", serverSupabase: () => db };
  if (name === "@/lib/storage/images") return {
    uploadImage: async (_bucket, file) => { log.push(["upload", file]); return { error: uploadFails && log.filter(([kind]) => kind === "upload").length === uploadFails ? new Error("storage") : null }; },
    removeImages: async (_bucket, files) => { log.push(["remove", files]); return { error: null }; },
    imageUrls: async (_bucket, files) => new Map(files.map((file, i) => [file, `/api/private-images/${i}`])),
  };
  if (name === "@/lib/legal/agreements") return { hasRequiredAgreements: () => agreed };
  if (name === "@/lib/server/log") return { logFailure: (scope) => log.push(["failure", scope]) };
  if (name.startsWith("@/")) return load.call(this, path.join(root, name.slice(2)), ...args);
  return load.call(this, name, ...args);
};
const { DEFAULT_POSE, parsePoseState } = require("../types/pose.ts");
const { buildPrompt } = require("../lib/providers/prompt.ts");
const { openaiAdapter } = require("../lib/providers/openai.ts");
const { analysisPromptText } = require("../lib/generation/pre-analysis.ts");
const { drawingStylePaths } = require("../lib/generation/drawing-style.ts");
const { resultScene } = require("../lib/server/feed.ts");
const routes = require("../app/api/drawing-styles/route.ts");
const item = require("../app/api/drawing-styles/[id]/route.ts");

test.beforeEach(() => {
  log = []; sent = []; uploadFails = 0; agreed = true;
  found = { data: row, error: null }; updated = { data: row, error: null }; made = { data: row, error: null };
});
const picture = (type = "image/png", size = 3) => new File([new Uint8Array(size)], "p", { type });
const form = (values) => { const f = new FormData(); for (const [key, value] of values) f.append(key, value); return f; };
const post = (values) => routes.POST(new Request("https://x.test/api", { method: "POST", body: form(values) }));
const patch = (values, id = STYLE) => item.PATCH(new Request("https://x.test/api", { method: "PATCH", body: form(values) }), { params: Promise.resolve({ id }) });
const kinds = (kind) => log.filter(([name]) => name === kind);

test("a style needs a name, one to three pictures and the member's word that they may be used", async () => {
  const good = [["name", " 내 웹툰 "], ["file", picture()], ["file", picture("image/jpeg")], ["rights", "true"]];
  const answer = await post(good);
  assert.equal(answer.status, 201);
  const { item: body } = await answer.json();
  assert.deepEqual(body.images.map(({ key }) => key), ["one", "two"]);
  assert.ok(!JSON.stringify(body).includes("style-x"), "the answer does not say where the pictures are kept");
  const [, args] = kinds("create_drawing_style")[0];
  assert.deepEqual([args.p_owner, args.p_name, args.p_paths.length], ["member", "내 웹툰", 2]);
  assert.match(args.p_paths[1], /^style-\w+\/\w+\.jpg$/);
  log = [];
  for (const bad of [
    good.filter(([key]) => key !== "rights"), good.filter(([key]) => key !== "file"), good.filter(([key]) => key !== "name"),
    [...good, ["file", picture()], ["file", picture()]], [["name", "가".repeat(21)], ...good.slice(1)], [...good, ["file", picture("image/gif")]],
    [...good, ["file", picture("image/png", 10 * 1024 * 1024 + 1)]],
  ]) assert.equal((await post(bad)).status, 400);
  agreed = false;
  assert.equal((await post(good)).status, 403);
  assert.deepEqual(log, [], "nothing is stored for a refused request");
});

test("files are taken back when no style was made, and kept when that is not certain", async () => {
  const good = [["name", "a"], ["file", picture()], ["file", picture()], ["rights", "true"]];
  made = { data: null, error: { message: "DRAWING_STYLE_LIMIT" } };
  const full = await post(good);
  assert.deepEqual([full.status, (await full.json()).code, kinds("remove")[0][1].length], [409, "DRAWING_STYLE_LIMIT", 2]);
  log = []; made = { data: null, error: { code: "PGRST202" } };
  assert.equal((await post(good)).status, 503);
  assert.equal(kinds("remove").length, 1);
  log = []; made = { data: null, error: { message: "connection lost" } };
  assert.equal((await post(good)).status, 500);
  assert.equal(kinds("remove").length, 0);
  log = []; uploadFails = 2;
  assert.equal((await post(good)).status, 500);
  assert.equal(kinds("remove")[0][1].length, 1, "the first file of a half upload");
  assert.equal(kinds("create_drawing_style").length, 0);
});

test("a change keeps, removes and adds pictures; new ones need the member's word again", async () => {
  assert.equal((await patch([["name", "새 이름"], ["keep", "two"], ["file", picture()], ["rights", "true"]])).status, 200);
  const [, values] = kinds("drawing_styles.update")[0];
  assert.equal(values.name, "새 이름");
  assert.equal(values.paths[0], "style-x/two.png");
  assert.equal(values.paths.length, 2);
  assert.ok(log.some(([name, key, value]) => name === "drawing_styles.eq" && key === "paths" && value === '{"style-x/one.png","style-x/two.png"}'), "saved over what was read");
  log = [];
  assert.equal((await patch([["name", "a"], ["keep", "one"]])).status, 200, "no new picture, no new promise");
  assert.equal("rights_confirmed_at" in kinds("drawing_styles.update")[0][1], false);
  for (const bad of [[["name", "a"]], [["name", "a"], ["keep", "someone-else"]], [["name", "a"], ["keep", "one"], ["file", picture()]], [["name", "a"], ["keep", "one"], ["keep", "two"], ["file", picture()], ["file", picture()], ["rights", "true"]]])
    assert.equal((await patch(bad)).status, 400);
  log = []; updated = { data: null, error: null };
  assert.equal((await patch([["name", "a"], ["keep", "one"], ["file", picture()], ["rights", "true"]])).status, 404, "changed in another tab meanwhile");
  assert.equal(kinds("remove")[0][1].length, 1);
  found = { data: null, error: null };
  assert.equal((await patch([["name", "a"], ["keep", "one"]])).status, 404);
  assert.equal((await patch([["name", "a"]], "not-an-id")).status, 404);
});

test("before bootstrap/0036 the list says it is not available and nobody has a style", async () => {
  found = { data: null, error: { code: "PGRST205" } };
  assert.deepEqual(await (await routes.GET()).json(), { available: false, items: [] });
  assert.equal(await drawingStylePaths(db, "member", STYLE), null);
  found = { data: null, error: { code: "08006" } };
  assert.equal((await routes.GET()).status, 500);
  await assert.rejects(drawingStylePaths(db, "member", STYLE));
});

const characters = [{ name: "A", meta: {} }], figures = [{ characterIndex: 0, descriptor: "in the center" }];
const scene = (over) => parsePoseState({ ...DEFAULT_POSE, ...over });

test("the prompt follows the member's pictures inside the chosen coloring type", () => {
  const own = (style, count) => buildPrompt(characters, figures, scene({ style, drawingStyleId: STYLE }), undefined, count);
  const color = own("color_basic", 3);
  assert.match(color, /\[IMAGE 3\], \[IMAGE 4\], \[IMAGE 5\] together are the STYLE REFERENCE/);
  assert.match(color, /ART STYLE: the hand of the artist who drew the style reference/);
  assert.match(color, /fully colored illustration.*the way the style reference is drawn/);
  assert.doesNotMatch(color, /keep the character reference image's own art style/i);
  const line = own("line_basic", 2);
  assert.match(line, /LINE ART only/);
  assert.match(line, /as line art only/);
  assert.doesNotMatch(line, /their coloring and shading method|Lighting:/);
  const mono = own("mono_noir", 1);
  assert.match(mono, /\[IMAGE 3\] is a STYLE REFERENCE/);
  assert.match(mono, /No color at all/);
  assert.doesNotMatch(mono, /film-noir/);
  const back = buildPrompt(characters, figures, scene({ style: "color_basic", drawingStyleId: STYLE }), undefined, 3, null, null, true, [{ characterIndex: 0, view: "back" }]);
  assert.match(back, /\[IMAGE 6\] is a COMPOSITION REFERENCE/);
  assert.match(back, /\[IMAGE 7\] shows the SAME character/);
  assert.equal(buildPrompt(characters, figures, scene({ style: "color_cel" }), undefined, 1), buildPrompt(characters, figures, scene({ style: "color_cel" }), undefined, true), "built-in styles are unchanged");
  const analysed = JSON.stringify(analysisPromptText({ pose: scene({ style: "color_cel", drawingStyleId: STYLE }), figures, characterNames: ["A"] }));
  assert.match(analysed, /artist who drew the style reference/);
  assert.doesNotMatch(analysed, /anime cel shading/);
});

test("the pictures are sent where the prompt names them", async () => {
  const image = { buffer: Buffer.from("x"), mime: "image/png" };
  await openaiAdapter.generate({ characters: [{ name: "A", meta: {}, image }], figures, poseRenderImage: image, styleImages: [image, { ...image, mime: "image/webp" }],
    viewImages: [{ characterIndex: 0, view: "back", image }], pose: scene({ style: "color_basic", drawingStyleId: STYLE }), apiKey: "k", size: { w: 1024, h: 1536, aspect: "3:4" } });
  assert.deepEqual(sent[0].image, ["ref1.png", "pose.png", "style1.png", "style2.webp", "back1.png"]);
  assert.match(sent[0].prompt, /\[IMAGE 3\], \[IMAGE 4\] together/);
  assert.match(sent[0].prompt, /\[IMAGE 5\] shows the SAME character/);
});

test("a public work tells only that it is the author's own style", () => {
  const { settings } = resultScene({ ...DEFAULT_POSE, style: "color_watercolor", drawingStyleId: STYLE });
  assert.deepEqual([settings.ownStyle, settings.style], [true, "color_basic"]);
  assert.ok(!JSON.stringify(settings).includes(STYLE));
  assert.equal("ownStyle" in resultScene({ ...DEFAULT_POSE, style: "color_watercolor" }).settings, false);
});

test("a generation loads only its owner's style, and draws in the built-in one when it is gone", () => {
  const run = fs.readFileSync(path.join(root, "lib/generation/run.ts"), "utf8");
  assert.match(run, /drawingStylePaths\(sb, gen\.owner, scene\.drawingStyleId\)/);
  assert.match(run, /ownStyle \? scene : \{ \.\.\.scene, drawingStyleId: undefined \}/);
  const route = fs.readFileSync(path.join(root, "app/api/generate/route.ts"), "utf8");
  assert.ok(route.indexOf("drawingStylePaths(sb, user.id") < route.indexOf("uploadImage(RENDER_BUCKET"), "refused before anything is stored or charged");
});
