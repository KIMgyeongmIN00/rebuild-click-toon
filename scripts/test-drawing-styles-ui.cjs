/* eslint-disable @typescript-eslint/no-require-imports */
// 내 그림체 screens: the list, a new style, managing one, and choosing it in the workshop. Every answer is
// made up. Start the app first (npm run dev); optionally set TEST_BASE_URL, CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");
const { openPage, origin } = require("./made-up-session.cjs");

const shots = process.env.SCREENSHOT_DIR;
const picture = "/ex-feed/high_five-haru-kai.jpg";
const id = (n) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const style = (n, name, count) => ({ id: id(n), name, createdAt: "2026-12-30T00:00:00Z", images: Array.from({ length: count }, (_, i) => ({ key: `k${n}${i}`, url: picture })) });
const file = { name: "p.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") };

async function run(browser, width, height) {
  let items = [style(1, "내 웹툰 1화", 3), style(2, "연필 낙서", 1)], available = true;
  const view = await openPage(browser, { viewport: { width, height }, api: (pathname, request) => {
    if (pathname === "/api/drawing-styles" && request.method() === "POST") { items = [...items, style(3, "새것", 1)]; return { status: 201, json: { item: items[2] } }; }
    if (pathname === "/api/drawing-styles") return { json: { available, items } };
    if (pathname.startsWith("/api/drawing-styles/")) { if (request.method() === "DELETE") items = items.filter((item) => !pathname.endsWith(item.id)); return { json: { ok: true } }; }
    if (pathname === "/api/characters") return { json: { items: [] } };
    return null;
  } });
  const { context, page, errors, calls, fits } = view;
  const shot = async (name) => { assert.ok(await fits(), `${name} fits ${width}px`); if (shots) await page.screenshot({ path: path.join(shots, `styles-${name}-${width}.png`), fullPage: name !== "workshop" }); };
  await page.goto(`${origin}/my-styles`, { waitUntil: "load", timeout: 60000 });
  await page.getByText("5개 중 2개 사용 중").waitFor();
  await page.getByRole("heading", { name: "내 웹툰 1화" }).waitFor();
  await shot("list");

  await page.getByRole("link", { name: /새 그림체/ }).click();
  const make = page.getByRole("button", { name: "만들기", exact: true });
  await make.click();
  await page.getByText("그림을 1장 이상 넣어 주세요.").waitFor();
  await page.getByLabel("그림 넣기").setInputFiles([file, file, file, file]);
  assert.equal(await page.getByRole("button", { name: /^그림 \d 빼기$/ }).count(), 3, "at most three");
  assert.equal(await page.getByLabel("그림 넣기").count(), 0);
  await page.getByLabel("그림체 이름").fill("새것");
  await make.click();
  await page.getByText("직접 그렸거나 써도 되는 그림인지 확인해 주세요.").waitFor();
  assert.equal(calls.filter((call) => call.method === "POST" && call.path === "/api/drawing-styles").length, 0);
  await shot("new");
  await page.getByRole("checkbox").check();
  await make.click();
  await page.getByText("5개 중 3개 사용 중").waitFor();
  const body = calls.find((call) => call.method === "POST" && call.path === "/api/drawing-styles").body;
  assert.equal(body.match(/name="file"/g).length, 3);
  assert.match(body, /name="rights"\r\n\r\ntrue/);

  await page.getByRole("link", { name: "연필 낙서 관리" }).click();
  const save = page.getByRole("button", { name: "저장" });
  await save.waitFor();
  assert.ok(await save.isDisabled(), "nothing changed yet");
  await page.getByLabel("그림체 이름").fill("연필");
  await shot("manage");
  await page.getByRole("button", { name: "지우기" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "지우기" }).click();
  await page.getByText("5개 중 2개 사용 중").waitFor();

  // The workshop: chosen from the link, kept when the coloring type changes, left by a built-in one.
  await page.evaluate(() => localStorage.setItem("clicktoon:generation-drawer-open", "1"));
  await page.goto(`${origin}/workshop?drawingStyle=${id(1)}`, { waitUntil: "load", timeout: 60000 });
  const mine = page.getByRole("radio", { name: /내 웹툰 1화/ });
  await mine.waitFor({ timeout: 40000 });
  const checked = (locator, value) => page.waitForFunction(([element, want]) => element.getAttribute("aria-checked") === want, [locator, value]);
  await checked(await mine.elementHandle(), "true");
  await page.getByRole("radiogroup", { name: "색칠 방식" }).getByRole("radio", { name: "흑백" }).click();
  await page.getByRole("radio", { name: /느와르/ }).waitFor();
  assert.equal(await mine.getAttribute("aria-checked"), "true");
  assert.equal(await page.getByRole("radiogroup", { name: "그림체" }).locator('[aria-checked="true"]').count(), 1);
  await mine.scrollIntoViewIfNeeded();
  await shot("workshop");
  await page.waitForFunction((styleId) => Object.entries(localStorage).some(([key, value]) => key.includes("pose") && value.includes(styleId)), id(1));
  assert.match(await page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([key]) => key.includes("pose")))), new RegExp(id(1)), "kept with the scene");
  await page.getByRole("radio", { name: /느와르/ }).click();
  await checked(await mine.elementHandle(), "false");
  await page.getByRole("link", { name: "내 그림체 관리" }).waitFor();

  // Character creation offers the same styles in the place of uploaded pictures.
  await page.evaluate(() => localStorage.setItem("clicktoon:character-draft", JSON.stringify({ step: 2, creation: { genre: { picks: ["로맨스"], custom: [] } }, name: "", note: "" })));
  await page.goto(`${origin}/characters/new?mode=create`, { waitUntil: "load", timeout: 60000 });
  const pick = page.getByRole("button", { name: "내 웹툰 1화" });
  await pick.waitFor({ timeout: 8000 });
  const uploads = page.getByRole("region", { name: "원하는 그림체" });
  assert.equal(await uploads.count(), 1);
  await pick.click();
  assert.equal(await pick.getAttribute("aria-pressed"), "true");
  assert.equal(await uploads.count(), 0);
  await shot("create");
  available = false; items = [];
  await page.goto(`${origin}/my-styles`, { waitUntil: "load", timeout: 60000 });
  await page.getByText("아직 준비하고 있어요").waitFor();
  assert.deepEqual(errors, []);
  await context.close();
}

(async () => {
  const browser = await chromium.launch(launchOptions());
  try {
    await Promise.all([run(browser, 1280, 860), run(browser, 390, 844)]);
    const visitor = await openPage(browser, { viewport: { width: 768, height: 900 }, signedIn: false });
    await visitor.page.goto(`${origin}/my-styles`, { waitUntil: "load", timeout: 60000 });
    await visitor.page.getByText("로그인하면 내 그림체를 만들 수 있어요").waitFor();
    assert.ok(await visitor.fits());
    if (shots) await visitor.page.screenshot({ path: path.join(shots, "styles-visitor-768.png") });
    console.log("drawing styles UI: ok");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
