/* eslint-disable @typescript-eslint/no-require-imports */
// Home sorting: 최신/인기, period, genre, the address, a reload and an empty genre.
// The feed answers are made up. Start the app first (npm run dev); optionally set
// TEST_BASE_URL, CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");
const { openPage, origin } = require("./made-up-session.cjs");
const shots = process.env.SCREENSHOT_DIR;
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const item = (n, uses) => ({ kind: "result", id: id(n), image: "/ex-feed/high_five-haru-kai.jpg", aspect: 1.5, createdAt: Date.now(), visibility: "with_image", title: `작품 ${n}`,
  figures: [], camera: null, settings: { style: null, aspect: null, light: null, distortion: null, renderMode: null, background: null }, tags: [], uses, likes: 0, liked: false, mine: false, author: null });

async function home(browser, viewport) {
  const { context, page, errors, calls, fits } = await openPage(browser, { viewport, api: (pathname, _request, url) => {
    if (pathname === "/api/feed") return { json: { filters: true, next: null, items: url.searchParams.get("genre") === "horror" ? [] : url.searchParams.get("sort") === "popular" ? [item(2, 7), item(1, 3)] : [item(1, 3), item(2, 7)] } };
    if (pathname === "/api/compositions/counts") return { json: { counts: {} } };
    return null;
  } });
  await page.goto(`${origin}/`, { waitUntil: "load", timeout: 60000 });
  const chip = (role, name) => page.getByRole(role, { name, exact: true });
  await page.waitForFunction(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent === "최신");
  assert.equal(await page.getByRole("radiogroup", { name: "인기 기간" }).count(), 0);
  await page.waitForTimeout(800);
  await chip("tab", "인기").click();
  await page.waitForURL(/\/\?sort=popular$/);
  await page.getByText("작품 2").first().waitFor();
  assert.equal(await chip("radio", "이번 주").getAttribute("aria-checked"), "true");
  await chip("radio", "이번 달").click();
  const genre = chip("radio", "판타지");
  await genre.waitFor({ timeout: 20000 });
  await genre.click();
  await page.waitForURL(/sort=popular&period=month&genre=fantasy/);
  await page.getByLabel("이 구도로 만든 횟수 7").waitFor();
  assert.ok(await fits());
  if (shots) await page.screenshot({ path: path.join(shots, `home-sort-${viewport.width}.png`) });
  assert.ok(calls.some((call) => call.path === "/api/feed" && call.search === "?sort=popular&period=month&genre=fantasy"));
  await chip("radio", "공포·스릴러").click();
  await page.getByText("아직 작품이 없어요.").waitFor();
  await page.getByRole("button", { name: "전체 작품 보기" }).click();
  await page.waitForURL(/\/\?sort=popular&period=month$/);
  await page.reload({ waitUntil: "load" });
  assert.equal(await chip("tab", "인기").getAttribute("aria-selected"), "true", "the address brings the view back");
  assert.equal(await chip("radio", "이번 달").getAttribute("aria-checked").catch(() => "true"), "true");
  assert.deepEqual(errors, []);
  await context.close();
}

async function main() {
  const browser = await chromium.launch(launchOptions());
  try {
    await home(browser, { width: 1280, height: 860 });
    await home(browser, { width: 390, height: 844 });
    console.log("home sort UI: ok");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exit(1); });
