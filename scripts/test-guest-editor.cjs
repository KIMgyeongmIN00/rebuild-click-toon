/* eslint-disable @typescript-eslint/no-require-imports */
// Isolated, unauthenticated browser smoke test. Start the rebuild app first.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");

async function main() {
  const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
  const browser = await chromium.launch(launchOptions());
  const context = await browser.newContext({ locale: "ko-KR", viewport: { width: 1280, height: 900 } });
  // Visitors get the photo popup on their first entry; this test is about the scene, so mark it seen.
  await context.addInitScript(() => { localStorage.setItem("clicktoon:photo-intro-seen:guest", "1"); localStorage.setItem("clicktoon:workshop-guide-seen", "1"); });
  try {
    const page = await context.newPage();
    await page.goto(`${origin}/workshop`, { waitUntil: "domcontentloaded" });
    const count = page.getByText(/장면 구성 · \d\/\d/);
    await count.waitFor();
    await page.waitForFunction(() => localStorage.getItem("clicktoon:pose:ultimate:last:v2"));
    assert.match(await count.textContent(), /1\//);
    await page.getByRole("button", { name: "인물 추가" }).click();
    await page.waitForFunction(() => document.body.innerText.includes("장면 구성 · 2/"));
    // Storage is debounced; wait for the actual saved scene, not a fixed delay.
    await page.waitForFunction(() => Object.entries(localStorage).some(([key, value]) => {
      if (!key.includes("pose")) return false;
      try { return JSON.parse(value).figures?.length === 2; } catch { return false; }
    }));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.body.innerText.includes("장면 구성 · 2/"));
    // "이 자세로 그림 만들기" starts right away; the settings live in the drawer above it.
    await page.getByRole("button", { name: "이 자세로 그림 만들기", exact: true }).click();
    // Guests go to login with a way back to the workroom.
    await page.waitForURL((url) => url.pathname === "/login" && url.searchParams.get("next") === "/workshop");
    await page.goto(`${origin}/workshop`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.body.innerText.includes("장면 구성 · 2/"));
    await page.goto(`${origin}/characters/new`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "그림 올리기", exact: true }).click();
    await page.getByText("그림을 올리려면 로그인해 주세요").waitFor();
    assert.equal(await page.locator('input[type="file"]').count(), 0);
    const response = await page.request.post(`${origin}/api/characters`, { multipart: {} });
    assert.equal(response.status(), 401);
    console.log("Guest scene persists through reload and login navigation; reference upload is gated in UI and API.");
  } finally {
    await context.close();
    await browser.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
