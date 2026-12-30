/* eslint-disable @typescript-eslint/no-require-imports */
// Menu descriptions (PC tooltip, phone text) and the first-visit notes in the workshop.
// Start the app first (npm run dev); optionally set TEST_BASE_URL, CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");
const { openPage, origin } = require("./made-up-session.cjs");
const shots = process.env.SCREENSHOT_DIR;

async function workshop(browser, viewport) {
  const { context, page, errors, fits } = await openPage(browser, { viewport, signedIn: false, init: () => { if (!sessionStorage.getItem("again")) localStorage.removeItem("clicktoon:workshop-guide-seen"); } });
  await page.goto(`${origin}/workshop`, { waitUntil: "domcontentloaded", timeout: 60000 });
  const shot = (name) => shots && page.screenshot({ path: path.join(shots, `names-${name}-${viewport.width}.png`) });
  for (const [step, next] of [[1, "다음"], [2, "다음"], [3, "알겠어요"]]) {
    const note = page.locator(`[data-first-visit-guide="${step}"]`);
    await note.waitFor({ timeout: 60000 });
    const box = await note.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= viewport.width && box.y >= 0 && box.y + box.height <= viewport.height, `note ${step} is on screen (${JSON.stringify(box)})`);
    await shot(`guide-${step}`);
    await note.getByRole("button", { name: next }).click();
  }
  assert.equal(await page.locator("[data-first-visit-guide]").count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("clicktoon:workshop-guide-seen")), "1");
  const bar = await page.locator("[data-gizmo-bar]").boundingBox();
  assert.ok(bar.x >= 0 && bar.x + bar.width <= viewport.width, "the mode bar fits");
  assert.ok(await fits());
  await page.evaluate(() => sessionStorage.setItem("again", "1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-joint-dot]", { state: "attached", timeout: 60000 });
  await page.waitForTimeout(1500);
  assert.equal(await page.locator("[data-first-visit-guide]").count(), 0, "shown once");
  assert.deepEqual(errors, []);
  await context.close();
}

async function menu(browser) {
  const pc = await openPage(browser, { viewport: { width: 1280, height: 800 }, signedIn: false });
  await pc.page.goto(`${origin}/characters`, { waitUntil: "load", timeout: 60000 });
  const tip = pc.page.getByRole("tooltip", { name: "인형을 움직여 자세를 잡으면 그 자세대로 그려요" });
  assert.equal(await tip.count(), 0);
  await pc.page.getByRole("link", { name: "포즈 작업실" }).first().hover();
  await tip.waitFor();
  if (shots) await pc.page.screenshot({ path: path.join(shots, "names-menu-1280.png") });
  await pc.context.close();
  const phone = await openPage(browser, { viewport: { width: 390, height: 844 }, signedIn: false });
  await phone.page.goto(`${origin}/characters`, { waitUntil: "load", timeout: 60000 });
  await phone.page.getByRole("button", { name: "메뉴 열기" }).click();
  await phone.page.getByText("지금까지 만든 그림을 다시 보고 내려받아요").locator("visible=true").waitFor();
  if (shots) await phone.page.screenshot({ path: path.join(shots, "names-menu-390.png") });
  await phone.context.close();
}

async function main() {
  const browser = await chromium.launch(launchOptions());
  try {
    await menu(browser);
    await workshop(browser, { width: 1440, height: 900 });
    await workshop(browser, { width: 390, height: 844 });
    console.log("plain names UI: ok");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exit(1); });
