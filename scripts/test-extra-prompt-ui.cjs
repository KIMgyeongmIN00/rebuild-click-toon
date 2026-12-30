/* eslint-disable @typescript-eslint/no-require-imports */
// 추가 지시 접기 (components/extra-prompt.tsx) in the feed detail window: folded to four lines,
// whole text copied while folded, keyboard toggle, folded again on the next work, no box without
// a prompt, and the settings and actions in view on a PC. Every API answer is made up here.
// Start the app first (npm run dev); optionally set TEST_BASE_URL, CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");

const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
const shots = process.env.SCREENSHOT_DIR;
const VIEWPORTS = [{ name: "pc-1280", width: 1280, height: 800 }, { name: "mobile-390", width: 390, height: 844 }, { name: "mobile-360", width: 360, height: 640 }];
const LONG = "Preserve the registered character and follow the provided pose exactly. ".repeat(14).trim();
const SHORT = "비 오는 날, 웃는 표정";
const image = `/ex-feed/${fs.readdirSync(path.join(__dirname, "../public/ex-feed")).filter((name) => name.endsWith(".webp")).sort()[0]}`;

const work = (n, title, extraPrompt, promptHidden = false) => ({
  kind: "result", id: `00000000-0000-4000-8000-00000000000${n}`, image, aspect: 0.75, createdAt: Date.UTC(2026, 11, 2),
  visibility: promptHidden ? "composition" : "with_image", figures: [], camera: null, title, tags: [],
  settings: { style: null, aspect: "3:4", light: null, distortion: null, renderMode: null, background: "white" },
  uses: 0, likes: 0, liked: false, mine: false, author: null, extraPrompt, promptHidden,
});
const WORKS = [work(1, "긴 지시", LONG), work(2, "또 긴 지시", `${LONG} B`), work(3, "짧은 지시", SHORT), work(4, "지시 없음", null), work(5, "숨긴 지시", null, true)];

async function run(browser, viewport) {
  const mobile = viewport.width < 500;
  const context = await browser.newContext({ locale: "ko-KR", viewport, hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce" });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route((url) => url.origin !== origin, (request) => request.abort());
  await page.route((url) => url.origin === origin && url.pathname.startsWith("/api/"), (request) => {
    const { pathname } = new URL(request.request().url());
    if (pathname === "/api/feed") return request.fulfill({ json: { items: WORKS, next: null } });
    const item = WORKS.find(({ id }) => pathname === `/api/feed/${id}`);
    if (item) return request.fulfill({ json: { item } });
    if (pathname === "/api/compositions/counts") return request.fulfill({ json: { counts: {} } });
    return request.fulfill({ status: 401, json: {} });
  });
  await page.goto(`${origin}/`, { waitUntil: "networkidle", timeout: 90000 });
  // The first page of 최신 comes with the server's HTML, so take a sort the browser asks for.
  await page.getByRole("tab", { name: "인기" }).click();
  await page.getByText("긴 지시", { exact: true }).first().waitFor({ timeout: 30000 });
  // Off centre: hovering puts an eye button in the middle of the card.
  await page.getByRole("button", { name: /^긴 지시/ }).first().click({ position: { x: 24, y: 70 } });

  const dialog = page.getByRole("dialog", { name: /상세$/ });
  const unfold = dialog.getByRole("button", { name: "추가 지시 펼치기" });
  const fold = dialog.getByRole("button", { name: "추가 지시 접기" });
  const text = dialog.getByText("Preserve the registered", { exact: false });
  const next = async (title) => {
    await dialog.getByRole("button", { name: "다음 그림" }).click();
    await dialog.getByRole("heading", { name: title, exact: true }).waitFor();
  };
  const shot = (name) => shots && page.screenshot({ path: path.join(shots, `prompt-${name}-${viewport.name}.png`) });
  const lines = () => text.evaluate((node) => Math.round(node.clientHeight / parseFloat(getComputedStyle(node).lineHeight)));
  // Inside the window and not cut by any scrolling ancestor.
  const inView = (locator) => locator.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return box.top >= 0 && box.bottom <= innerHeight && !!hit && (node.contains(hit) || hit.contains(node));
  });

  await unfold.waitFor();
  assert.equal(await lines(), 4, "folded to four lines");
  assert.equal(await unfold.getAttribute("aria-expanded"), "false");
  assert.equal(await text.evaluate((node) => node.getBoundingClientRect().top - node.parentElement.getBoundingClientRect().top), 12, "the text keeps its distance from the box");
  const actions = [dialog.getByRole("button", { name: "이 구도로 만들기" }), dialog.getByRole("link", { name: "구도만 가져오기" }), dialog.getByRole("button", { name: "공유 링크 복사" })];
  // The cookie notice covers the bottom on a first visit.
  // By key: the development badge can lie over the button on a phone.
  await page.getByRole("button", { name: "필수만" }).press("Enter");
  for (const part of actions) assert.ok(await inView(part), "actions are in view as soon as the window opens");
  if (!mobile) for (const part of [dialog.getByText("그림 스타일"), dialog.getByText("렌즈 왜곡")]) assert.ok(await inView(part), "settings need no scrolling");

  await shot("folded");
  await dialog.getByRole("button", { name: "추가 지시 복사" }).click();
  const toast = page.locator("[data-sonner-toast]", { hasText: "복사 완료" });
  await toast.waitFor();
  const shownAt = Date.now();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), LONG, "the whole text is copied while folded");
  assert.equal(await lines(), 4, "copying does not unfold");
  await page.waitForTimeout(300);
  const box = await toast.boundingBox();
  assert.ok(Math.abs(box.x + box.width / 2 - viewport.width / 2) < 60 && box.y > viewport.height / 2, "the notice is at the bottom centre");
  await shot("copied");
  await toast.waitFor({ state: "detached", timeout: 5000 });
  assert.ok(Date.now() - shownAt < 3500, "the notice leaves after about two seconds");

  await unfold.focus();
  await page.keyboard.press("Enter");
  await fold.waitFor();
  assert.ok(await lines() > 4, "Enter unfolds");
  assert.equal(await text.evaluate((node) => node.scrollHeight - node.clientHeight), 0, "nothing is cut when unfolded");
  await shot("unfolded");
  for (const part of actions) assert.ok(await inView(part), "actions stay in view while unfolded");
  if (mobile) {
    // A finger scrolls the window itself; a clipped window would not move.
    await page.mouse.move(viewport.width / 2, viewport.height / 2);
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 600); await page.waitForTimeout(60); }
    for (const part of [...actions, fold, dialog.getByRole("button", { name: "닫기" }).last()]) assert.ok(await inView(part), "the end of the text, the actions and close show together at the end");
    await shot("end");
    await fold.focus();
  }
  await page.keyboard.press("Space");
  await unfold.waitFor();
  await text.click();
  await fold.waitFor();

  await next("또 긴 지시");
  await unfold.waitFor();
  assert.equal(await lines(), 4, "the next work starts folded");
  await next("짧은 지시");
  await dialog.getByText(SHORT).waitFor();
  await page.waitForTimeout(200);
  assert.equal(await unfold.count() + await fold.count(), 0, "a short text has no arrow");
  assert.equal(await dialog.getByText(SHORT).evaluate((node) => getComputedStyle(node).maskImage), "none");
  await shot("short");
  await next("지시 없음");
  assert.equal(await dialog.getByText("추가 지시", { exact: false }).count(), 0, "no box without a prompt");
  await next("숨긴 지시");
  await dialog.getByText("원작자가 추가 지시를 공개하지 않았어요.", { exact: false }).waitFor();
  assert.equal(await dialog.getByRole("button", { name: "추가 지시 복사" }).count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, "no sideways scroll");
  assert.deepEqual(errors, []);
  await context.close();
}

(async () => {
  const browser = await chromium.launch(launchOptions());
  try {
    await Promise.all(VIEWPORTS.map((viewport) => run(browser, viewport)));
    console.log("extra prompt UI: ok");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
