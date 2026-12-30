/* eslint-disable @typescript-eslint/no-require-imports */
// "이 구도로 만들기" on a public work: the window, my character, one press to a generation request with the
// work's settings, and the visitor, no-character and no-credit answers. Nothing reaches the AI. Start the
// app first (npm run dev); optionally set TEST_BASE_URL, CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");
const { openPage, origin, quota } = require("./made-up-session.cjs");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) { return resolve.call(this, name.startsWith("@/") ? path.join(__dirname, "..", name.slice(2)) : name, ...args); };
const { DEFAULT_POSE } = require("../types/pose.ts");

const shots = process.env.SCREENSHOT_DIR;
const WORK = "00000000-0000-4000-8000-000000000001", MADE = "00000000-0000-4000-8000-000000000099";
const [KYLE, LIA] = ["00000000-0000-4000-8000-000000000011", "00000000-0000-4000-8000-000000000012"];
const picture = "/ex-feed/high_five-haru-kai.jpg";
const figure = { ...DEFAULT_POSE.figures[0], id: "theirs", characterId: null, rotationY: 0.5 };
const item = { kind: "result", id: WORK, image: picture, aspect: 1.5, createdAt: Date.now(), visibility: "with_image", title: "비 오는 옥상", figures: [figure], camera: null,
  settings: { style: "line_basic", aspect: "1:1", light: null, distortion: null, renderMode: "lineart", background: "white" }, tags: [], uses: 3, likes: 0, liked: false, mine: false, author: null };
const character = (id, name) => ({ id, name, ref_url: picture, thumb_url: picture, meta: {}, created_at: "2026-12-30T00:00:00Z" });

async function open(browser, { width = 1280, height = 860, signedIn = true, mine = [character(KYLE, "카일"), character(LIA, "리아")], left = 3, url = "/" } = {}) {
  const view = await openPage(browser, { viewport: { width, height }, signedIn, api: (pathname) => {
    if (pathname === "/api/feed") return { json: { filters: true, next: null, items: [item] } };
    if (pathname === `/api/feed/${WORK}`) return { json: { item: { ...item, extraPrompt: "비에 젖은 머리", promptHidden: false } } };
    if (pathname === "/api/characters") return { json: { items: mine } };
    if (pathname === "/api/quota" && signedIn) return { json: { ...quota, free: left } };
    if (pathname === "/api/generate") return { json: { generationId: MADE } };
    if (pathname === `/api/generations/${MADE}`) return { json: { generation: { status: "processing" } } };
    if (pathname.startsWith("/api/compositions/")) return { json: { counts: {} } };
    return null;
  } });
  await view.page.goto(origin + url, { waitUntil: "load", timeout: 60000 });
  return view;
}
async function openWindow(page) {
  // The server's own first page may show first; the made-up feed comes with the other sort.
  await page.waitForTimeout(800);
  await page.getByRole("tab", { name: "인기" }).click();
  const button = page.getByRole("button", { name: "비 오는 옥상 구도로 만들기" });
  await button.waitFor({ state: "attached" });
  await button.focus();
  await button.press("Enter");
  return page.getByRole("dialog", { name: "이 구도로 만들기" });
}
const sent = (calls) => calls.filter((call) => call.path === "/api/generate").map((call) => JSON.parse(call.body));

async function make(browser, width, height) {
  const { context, page, errors, calls, fits } = await open(browser, { width, height });
  const dialog = await openWindow(page);
  await dialog.getByText("비에 젖은 머리").waitFor();
  await dialog.getByText("흰색 단일 배경").waitFor();
  const go = dialog.getByRole("button", { name: "이대로 만들기" });
  await go.waitFor();
  const box = await go.boundingBox();
  assert.ok(box.y + box.height <= height, "the button is on screen without scrolling");
  assert.ok(await fits());
  assert.doesNotMatch(await dialog.innerText(), /템플릿/);
  await page.getByText("남은 생성 3회").waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, `make-${width}.png`) });
  await dialog.getByRole("button", { name: "캐릭터 바꾸기" }).click();
  await dialog.getByRole("radio", { name: "리아" }).click();
  if (width < 500) await dialog.getByRole("checkbox", { name: "추가 지시도 쓰기" }).uncheck();
  await dialog.getByRole("button", { name: "리아로 만들기" }).click();
  await page.waitForURL(/\/workshop$/, { timeout: 40000 });
  for (let i = 0; i < 150 && !sent(calls).length; i++) await page.waitForTimeout(200);
  await page.waitForTimeout(1200);
  const requests = sent(calls);
  assert.equal(requests.length, 1, "one press, one request");
  const [body] = requests;
  assert.deepEqual(body.pose.figures.map((entry) => [entry.characterId, entry.rotationY]), [[LIA, 0.5]]);
  assert.deepEqual([body.pose.style, body.pose.background, body.pose.aspect], ["line_basic", "white", "1:1"]);
  assert.equal(body.extraPrompt, width < 500 ? "" : "비에 젖은 머리");
  assert.deepEqual(body.source, { kind: "result", id: WORK, mode: "full", characterChanged: true, edited: false });
  assert.match(body.poseRenderDataUrl, /^data:image\/png;base64,.{1000}/);
  await page.getByText("이미지를 만들고 있어요").waitFor();
  assert.deepEqual(errors, []);
  await context.close();
}

async function others(browser) {
  const visitor = await open(browser, { signedIn: false });
  const dialog = await openWindow(visitor.page);
  const login = dialog.getByRole("link", { name: "로그인하고 만들기" });
  assert.equal(await login.getAttribute("href"), `/login?next=${encodeURIComponent(`/feed/${WORK}?make=1`)}`);
  await visitor.page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await visitor.context.close();

  const empty = await open(browser, { left: 0 });
  await (await openWindow(empty.page)).getByRole("link", { name: "이용권 보기" }).waitFor();
  assert.equal(await empty.page.getByRole("button", { name: "이대로 만들기" }).count(), 0);
  await empty.context.close();

  // The address alone opens the scene but never generates.
  const link = await open(browser, { url: `/workshop?from=${WORK}&mode=full&make=1` });
  await link.page.getByText("구도와 생성 설정을 불러왔어요", { exact: false }).first().waitFor();
  await link.page.waitForTimeout(3000);
  assert.equal(sent(link.calls).length, 0);
  await link.context.close();
}

async function main() {
  const browser = await chromium.launch(launchOptions());
  try {
    await others(browser);
    await make(browser, 1280, 860);
    await make(browser, 390, 844);
    console.log("make from work UI: ok");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exit(1); });
