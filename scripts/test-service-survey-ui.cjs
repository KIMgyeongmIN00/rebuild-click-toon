/* eslint-disable @typescript-eslint/no-require-imports */
// The satisfaction survey card: asked on the home, reasons for a low score, thanks for a high one, closing,
// and "의견 보내기" in the profile menu. Start the app first (npm run dev); optionally set TEST_BASE_URL,
// CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");
const { openPage, origin } = require("./made-up-session.cjs");
const shots = process.env.SCREENSHOT_DIR;

async function home(browser, viewport, ask) {
  const view = await openPage(browser, { viewport, api: (pathname, request) => {
    if (pathname === "/api/survey") return { json: request.method() === "POST" ? { ask } : { saved: true } };
    if (pathname === "/api/feed") return { json: { filters: true, next: null, items: [] } };
    if (pathname.startsWith("/api/compositions/")) return { json: { counts: {} } };
    return null;
  } });
  await view.page.goto(`${origin}/`, { waitUntil: "load", timeout: 60000 });
  const sent = (method) => view.calls.filter((call) => call.path === "/api/survey" && call.method === method);
  return { ...view, sent, card: view.page.locator("[data-survey]"), shot: (name) => shots && view.page.screenshot({ path: path.join(shots, `survey-${name}-${viewport.width}.png`) }) };
}

async function low(browser, viewport) {
  const { context, card, sent, shot, fits, errors } = await home(browser, viewport, true);
  await card.waitFor();
  await card.getByRole("radio", { name: "2점" }).click();
  await card.getByRole("button", { name: "속도" }).click();
  await card.getByRole("button", { name: "기타" }).click();
  await card.getByLabel("기타 이유").fill("손이 어색해요");
  assert.ok(await fits()); await shot("low");
  await card.getByRole("button", { name: "보내기" }).click();
  await card.getByText("고마워요", { exact: false }).waitFor();
  assert.deepEqual(JSON.parse(sent("PUT")[0].body), { from: "home", score: 2, reasons: ["speed", "other"], other: "손이 어색해요", opinion: "", device: viewport.width < 640 ? "mobile" : "pc" });
  await card.waitFor({ state: "detached" });
  assert.deepEqual([sent("POST").length, sent("DELETE").length], [1, 0]);
  assert.deepEqual(errors, []);
  await context.close();
}

async function high(browser) {
  const { context, card, sent } = await home(browser, { width: 1280, height: 860 }, true);
  await card.getByRole("radio", { name: "5점" }).click();
  await card.getByText("고마워요", { exact: false }).waitFor();
  assert.equal(JSON.parse(sent("PUT")[0].body).score, 5);
  await context.close();
}

async function closing(browser) {
  const first = await home(browser, { width: 1280, height: 860 }, true);
  await first.card.getByRole("button", { name: "나중에 할게요" }).click();
  await first.card.waitFor({ state: "detached" });
  await first.page.waitForTimeout(300);
  assert.equal(first.sent("DELETE").length, 1);
  await first.context.close();

  const menu = await home(browser, { width: 390, height: 844 }, false);
  await menu.page.waitForTimeout(4000);
  assert.equal(await menu.card.count(), 0, "not asked");
  await menu.page.getByRole("button", { name: "프로필 메뉴" }).click();
  await menu.page.getByRole("menuitem", { name: "의견 보내기" }).click();
  await menu.card.getByRole("radio", { name: "5점" }).click();
  await menu.card.getByLabel("의견 (선택)").fill("좋아요");
  await menu.shot("menu");
  await menu.card.getByRole("button", { name: "보내기" }).click();
  await menu.card.getByText("고마워요", { exact: false }).waitFor();
  const body = JSON.parse(menu.sent("PUT")[0].body);
  assert.deepEqual([body.from, body.score, body.opinion, body.reasons], ["menu", 5, "좋아요", []]);
  assert.deepEqual(menu.errors, []);
  await menu.context.close();
}

async function main() {
  const browser = await chromium.launch(launchOptions());
  try {
    await Promise.all([low(browser, { width: 1280, height: 860 }), high(browser)]);
    await Promise.all([low(browser, { width: 390, height: 844 }), closing(browser)]);
    console.log("service survey UI: ok");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exit(1); });
