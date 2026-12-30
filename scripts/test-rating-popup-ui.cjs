/* eslint-disable @typescript-eslint/no-require-imports */
// The workshop's rating popup: asked, rated, reasons, closing, the toolbar without the popup, and an
// app before bootstrap/0033. Start the app first (npm run dev); optionally set TEST_BASE_URL,
// CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");
const { openPage, origin } = require("./made-up-session.cjs");
const shots = process.env.SCREENSHOT_DIR;
const WORK = "11111111-1111-4111-8111-111111111111";

async function result(browser, viewport, { ask }) {
  const state = { rating: null, reason: null };
  const opened = await openPage(browser, {
    viewport, init: (id) => localStorage.setItem("clicktoon:active-generation", JSON.stringify({ id, startedAt: Date.now(), hidden: false })), initArg: WORK,
    api: (pathname, request) => {
      if (pathname === `/api/generations/${WORK}/feedback`) {
        if (request.method() === "POST") return { json: { ask } };
        if (request.method() === "PUT") { const { surface, ...next } = JSON.parse(request.postData()); void surface; Object.assign(state, next); return { json: state }; }
        return { json: { available: true, ...state } };
      }
      if (pathname === `/api/generations/${WORK}`) return { json: { generation: { status: "done" }, result_url: "/ex-feed/high_five-haru-kai.jpg", retryRootId: WORK, retryRemaining: 2 } };
      if (pathname === "/api/characters") return { json: { items: [] } };
      return null;
    },
  });
  await opened.page.goto(`${origin}/workshop`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await opened.page.getByRole("button", { name: "결과 보러 가기" }).click({ timeout: 60000 });
  await opened.page.getByRole("button", { name: "아쉬워요" }).first().waitFor();
  const puts = () => opened.calls.filter((call) => call.method === "PUT").map((call) => JSON.parse(call.body));
  const shot = (name) => shots && opened.page.screenshot({ path: path.join(shots, `rating-${name}-${viewport.width}.png`) });
  return { ...opened, puts, shot, popup: (step) => opened.page.locator(`[data-rating-popup="${step}"]`) };
}

async function asked(browser, viewport) {
  const { context, page, errors, puts, shot, popup, fits, calls } = await result(browser, viewport, { ask: true });
  await popup("ask").waitFor();
  assert.ok(await fits()); await shot("ask");
  const [popupBox, bar] = [await popup("ask").boundingBox(), await page.getByRole("button", { name: "결과 이미지 내려받기 (PNG)" }).boundingBox()];
  assert.ok(popupBox.y + popupBox.height <= bar.y || popupBox.x >= bar.x + bar.width, "the popup leaves the result bar alone");
  await popup("ask").getByRole("button", { name: "아쉬워요" }).click();
  await popup("reason").waitFor(); await shot("reason");
  const send = popup("reason").getByRole("button", { name: "보내기" });
  assert.equal(await send.isDisabled(), true);
  await popup("reason").getByRole("radio", { name: "손·얼굴이 어색해요" }).click();
  await send.click();
  await popup("thanks").waitFor();
  assert.deepEqual(puts(), [{ rating: "bad", reason: null, surface: "popup" }, { rating: "bad", reason: "hands_face", surface: "popup" }]);
  await page.locator("[data-rating-popup]").waitFor({ state: "detached" });
  assert.equal(calls.filter((call) => call.method === "POST" && call.path.endsWith("/feedback")).length, 1, "asked the server once");
  assert.deepEqual(errors, []);
  await context.close();
}

async function closing(browser, viewport) {
  const first = await result(browser, viewport, { ask: true });
  await first.popup("ask").getByRole("button", { name: "마음에 들어요" }).click();
  await first.page.locator("[data-rating-popup]").waitFor({ state: "detached" });
  assert.deepEqual(first.puts(), [{ rating: "good", reason: null, surface: "popup" }]);
  await first.context.close();
  // Not asked: the toolbar's 아쉬워요 still asks why; Escape keeps the rating.
  const second = await result(browser, viewport, { ask: false });
  const down = second.page.getByRole("button", { name: "아쉬워요" });
  assert.equal(await second.page.locator("[data-rating-popup]").count(), 0);
  await down.click();
  await second.popup("reason").waitFor();
  await second.page.keyboard.press("Escape");
  await second.page.locator("[data-rating-popup]").waitFor({ state: "detached" });
  assert.equal(await down.getAttribute("aria-pressed"), "true");
  await down.click();
  await second.page.locator('button[aria-label="아쉬워요"][aria-pressed="false"]').waitFor();
  assert.deepEqual(second.puts(), [{ rating: "bad", reason: null, surface: "toolbar" }, { rating: null, reason: null, surface: "toolbar" }]);
  assert.deepEqual([...first.errors, ...second.errors], []);
  await second.context.close();
}

async function main() {
  const browser = await chromium.launch(launchOptions());
  try {
    await asked(browser, { width: 1440, height: 900 });
    await asked(browser, { width: 390, height: 844 });
    await closing(browser, { width: 1280, height: 800 });
    console.log("rating popup UI: ok");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exit(1); });
