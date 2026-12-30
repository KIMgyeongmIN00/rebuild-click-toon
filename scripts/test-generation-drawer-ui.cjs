/* eslint-disable @typescript-eslint/no-require-imports */
// Generation drawer (분석 문서 6장 10단계): open, it covers the whole panel on wide screens; 04 더 원하는
// 것 stays above the button and steps aside while the list scrolls down. Never generates.
// Start the app first (npm run dev); optionally set TEST_BASE_URL, CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");

const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
const shots = process.env.SCREENSHOT_DIR;

async function open(browser, viewport) {
  const page = await browser.newPage({ locale: "ko-KR", viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500 });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // A generation request must never leave this test.
  await page.route("**/api/generate**", (route) => route.abort());
  await page.addInitScript(() => { localStorage.setItem("clicktoon:photo-intro-seen:guest", "1"); localStorage.setItem("clicktoon:workshop-guide-seen", "1"); });
  await page.goto(`${origin}/workshop`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByText(/장면 구성 · \d\/\d/).waitFor({ timeout: 60000 });
  // Hydrated (the canvas's joint points are client-only).
  await page.waitForSelector("[data-joint-dot]", { state: "attached", timeout: 60000 });
  await page.waitForTimeout(2500);
  return { page, errors };
}

const box = (locator) => locator.boundingBox();

async function desktop(browser) {
  const { page, errors } = await open(browser, { width: 1440, height: 900 });
  const aside = page.locator("aside").first();
  await page.getByRole("button", { name: "생성 설정 펼치기" }).click();
  const drawer = page.locator('[data-generation-drawer="open"]');
  await drawer.waitFor({ timeout: 5000 }).catch(async (error) => {
    if (shots) await page.screenshot({ path: path.join(shots, "debug-drawer.png") });
    console.log(await page.locator("[data-generation-drawer]").count(), await page.getByRole("button", { name: /생성 설정/ }).getAttribute("aria-expanded"));
    throw error;
  });
  await page.waitForTimeout(300);
  const [panel, cover] = [await box(aside), await box(drawer)];
  assert.ok(Math.abs(panel.y - cover.y) <= 2 && Math.abs(panel.height - cover.height) <= 3, `the open drawer covers the panel (${JSON.stringify(panel)} vs ${JSON.stringify(cover)})`);
  const prompt = page.locator("[data-drawer-prompt]");
  const button = page.getByRole("button", { name: "이 자세로 그림 만들기", exact: true });
  const [promptBox, buttonBox] = [await box(prompt), await box(button)];
  assert.ok(promptBox.y + promptBox.height <= buttonBox.y + 1, "04 sits right above the button");
  assert.ok(buttonBox.y + buttonBox.height <= panel.y + panel.height, "the button stays inside the panel");
  if (shots) await page.screenshot({ path: path.join(shots, "pc-1440-drawer-open.png") });

  // Scrolling the list down hides 04; scrolling back up brings it back.
  const list = page.locator("[data-drawer-list]");
  await list.evaluate((el) => { el.scrollTop = 0; });
  await page.waitForTimeout(100);
  await list.hover();
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(400);
  assert.equal(await prompt.getAttribute("data-hidden"), "", "04 steps aside while scrolling down");
  if (shots) await page.screenshot({ path: path.join(shots, "pc-1440-drawer-scrolled.png") });
  await page.mouse.wheel(0, -120);
  await page.waitForTimeout(400);
  assert.equal(await prompt.getAttribute("data-hidden"), null, "scrolling up brings 04 back");
  // Typing keeps it in view.
  await page.getByLabel(/04\. 더 원하는 것/).fill("웃는 얼굴");
  assert.equal(await prompt.getAttribute("data-hidden"), null);

  // Closing gives the panel back.
  await page.getByRole("button", { name: "생성 설정 접기" }).click();
  await page.locator('[data-generation-drawer="closed"]').waitFor();
  await page.getByRole("tab", { name: "세부조정" }).click();
  assert.deepEqual(errors, []);
  await page.close();
}

async function mobile(browser) {
  const { page, errors } = await open(browser, { width: 390, height: 844 });
  await page.getByRole("button", { name: "생성 설정 펼치기" }).tap();
  const drawer = page.locator('[data-generation-drawer="open"]');
  await drawer.waitFor();
  const prompt = page.locator("[data-drawer-prompt]");
  await prompt.scrollIntoViewIfNeeded();
  const [promptBox, buttonBox] = [await box(prompt), await box(page.getByRole("button", { name: "이 자세로 그림 만들기", exact: true }))];
  assert.ok(promptBox.y + promptBox.height <= buttonBox.y + 1, "04 above the button on a phone");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(width <= 390, `no sideways scroll (${width})`);
  if (shots) await page.screenshot({ path: path.join(shots, "mobile-390-drawer-open.png") });
  assert.deepEqual(errors, []);
  await page.close();
}

async function main() {
  const browser = await chromium.launch(launchOptions({ timeout: 10000 }));
  try {
    await desktop(browser);
    await mobile(browser);
    console.log("Generation drawer: covers the panel, 04 fixed above the button and hidden while scrolling down.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
