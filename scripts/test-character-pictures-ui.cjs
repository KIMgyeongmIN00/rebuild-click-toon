/* eslint-disable @typescript-eslint/no-require-imports */
// The character page: works the character appears in, and pictures of the character itself, apart.
// Every answer is made up. Start the app first (npm run dev); optionally set TEST_BASE_URL,
// CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");
const { openPage, origin } = require("./made-up-session.cjs");

const ID = "aaaaaaaa-0000-4000-8000-000000000001";
const picture = "/ex-feed/high_five-haru-kai.jpg";
const made = (n) => ({ id: `bbbbbbbb-0000-4000-8000-00000000000${n}`, provider: "openai", created_at: "2026-12-30T00:00:00Z", result_url: picture, thumb_url: picture });
const character = { id: ID, name: "미나", meta: { mainConcept: "검사", tags: [] }, pending: false, ref_url: picture, thumb_url: null, side_url: null, back_url: null };

async function run(browser, width, height, drawings) {
  const { context, page, errors, fits } = await openPage(browser, { viewport: { width, height },
    api: (pathname) => pathname === `/api/characters/${ID}` ? { json: { character, generations: [made(1), made(2)], drawings } } : null });
  await page.goto(`${origin}/characters/${ID}`, { waitUntil: "load", timeout: 60000 });
  const section = (name) => page.locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) });
  await section("이 캐릭터가 나온 작품").waitFor();
  assert.equal(await section("이 캐릭터가 나온 작품").locator("img").count(), 2);
  assert.equal(await section("AI로 만든 다른 캐릭터 그림").locator("img").count(), drawings.length);
  assert.ok(await fits(), `${width}px: no sideways scroll`);
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/character-pictures-${width}-${drawings.length}.png`, fullPage: true });
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`character page: ${width}px, ${drawings.length} other pictures ok`);
}

(async () => {
  const browser = await chromium.launch(launchOptions());
  try { await Promise.all([run(browser, 1280, 860, [made(3)]), run(browser, 390, 844, [made(3)]), run(browser, 390, 844, [])]); }
  catch (error) { console.error(error); process.exitCode = 1; }
  finally { await browser.close(); }
})();
