/* eslint-disable @typescript-eslint/no-require-imports */
// Workshop panel width: drag, limits, keyboard, double click, reload, folding. Never generates.
// Start the app first (npm run dev); optionally set TEST_BASE_URL, CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");
const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
const shots = process.env.SCREENSHOT_DIR;

async function main() {
  const browser = await chromium.launch(launchOptions());
  try {
    const page = await browser.newPage({ locale: "ko-KR", viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => { localStorage.setItem("clicktoon:photo-intro-seen:guest", "1"); localStorage.setItem("clicktoon:workshop-guide-seen", "1"); localStorage.setItem("clicktoon:cookie-consent", "denied"); });
    // Hydrated: the joint points are client-only, and the server's outline has gone.
    const ready = async () => {
      await page.waitForSelector("[data-joint-dot]", { state: "attached", timeout: 60000 });
      await page.locator("aside").first().waitFor();
      // The canvas starts at the browser's 300px until its first layout.
      await page.waitForFunction(() => (document.querySelector("canvas")?.getBoundingClientRect().width ?? 0) > 400, null, { timeout: 30000 });
      await page.waitForTimeout(1000);
    };
    await page.goto(`${origin}/workshop`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await ready();
    const edge = page.getByRole("separator", { name: "오른쪽 패널 너비" });
    const panel = async () => Math.round((await page.locator("aside").first().boundingBox()).width);
    const canvas = async () => Math.round((await page.locator("canvas").first().boundingBox()).width);
    const columns = () => page.locator("#workshop-panel-pose ul").first().evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(" ").length);
    const drag = async (dx, during) => {
      const { x, y, width, height } = await edge.boundingBox();
      await page.mouse.move(x + width / 2, y + height / 2);
      await page.mouse.down();
      await page.mouse.move(x + width / 2 + dx, y + height / 2, { steps: 8 });
      await during?.();
      await page.mouse.up();
      await page.waitForTimeout(200);
    };
    const start = await panel();
    assert.equal(start, 360, "the layout's own width");
    assert.equal(await edge.evaluate((node) => getComputedStyle(node).cursor), "col-resize");
    await page.getByRole("tab", { name: "자세" }).click();
    assert.equal(await columns(), 3);
    const before = await canvas();
    await drag(-140, async () => {
      assert.equal(await panel(), 500, "the panel follows the pointer");
      assert.equal(await canvas(), before, "the 3D view waits for the release");
    });
    assert.equal(await panel(), 500);
    assert.equal(await canvas(), before - 140);
    assert.equal(await columns(), 4);
    if (shots) await page.screenshot({ path: path.join(shots, "panel-500.png") });
    await page.reload({ waitUntil: "domcontentloaded" });
    await ready();
    assert.equal(await panel(), 500, "kept after a reload");
    await drag(-400);
    assert.equal(await panel(), 560, "stops at the maximum");
    await drag(600);
    assert.equal(await panel(), 280, "stops at the minimum");
    if (shots) await page.screenshot({ path: path.join(shots, "panel-280.png") });
    await edge.focus();
    await page.keyboard.press("ArrowLeft");
    assert.equal(await panel(), 296);
    await page.getByRole("button", { name: "포즈 작업실 접기" }).click();
    assert.equal(await edge.count(), 0);
    await page.getByRole("button", { name: "포즈 작업실 펼치기" }).first().click();
    assert.equal(await panel(), 296, "unfolds to the last width");
    await drag(-400);
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.waitForTimeout(300);
    assert.ok(await canvas() >= 480 - 36, "a narrow window keeps 480px for the canvas area (its padding included)");
    await page.setViewportSize({ width: 1440, height: 900 });
    await edge.dblclick();
    await page.waitForTimeout(200);
    assert.equal(await panel(), start, "a double click returns to the default");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await edge.isVisible(), false, "no handle on a phone");
    assert.deepEqual(errors, []);
    console.log("panel width UI: ok");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exit(1); });
