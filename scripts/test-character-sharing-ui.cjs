/* eslint-disable @typescript-eslint/no-require-imports */
// Sharing a character, saving another creator's from a public work, and where saved ones show up.
// Every answer is made up. Start the app first (npm run dev); optionally set TEST_BASE_URL, CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");
const { openPage, origin } = require("./made-up-session.cjs");

const shots = process.env.SCREENSHOT_DIR;
const [WORK, MINE, THEIRS] = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
const picture = "/ex-feed/high_five-haru-kai.jpg";
const maker = { id: "0123456789", name: "달빛작가", avatar: null };
const base = { owner: null, ref_path: "", thumb_path: null, ref_url: picture, thumb_url: picture, meta: { mainConcept: "검은 코트의 탐정", proportions: {}, tags: [] }, created_at: "2026-12-30T00:00:00Z" };
const work = { kind: "result", id: WORK, image: picture, aspect: 1.5, createdAt: Date.now(), visibility: "composition", title: "비 오는 옥상", figures: [], camera: null, tags: [], uses: 0, likes: 0, liked: false, mine: false,
  author: { id: "9876543210", name: "그린사람", avatar: null }, settings: { style: "line_basic", aspect: "1:1", light: null, distortion: null, renderMode: null }, extraPrompt: null, promptHidden: true };

async function run(browser, width, height) {
  const state = { shared: false, saved: false };
  const mine = () => ({ ...base, id: MINE, name: "카일", visibility: state.shared ? "shared" : "private" });
  const theirs = () => ({ ...base, id: THEIRS, name: "리아", shared: { maker, saved: state.saved } });
  const { context, page, errors, calls, fits } = await openPage(browser, { viewport: { width, height }, api: (pathname, request) => {
    if (pathname === `/api/characters/${MINE}/sharing`) { state.shared = request.postDataJSON().shared; return { json: {} }; }
    if (pathname === `/api/characters/${THEIRS}/save`) { state.saved = request.method() === "POST"; return { json: {} }; }
    if (pathname === `/api/characters/${MINE}`) return { json: { character: mine(), generations: [], drawings: [] } };
    if (pathname === `/api/characters/${THEIRS}`) return { json: { character: theirs(), generations: [], drawings: [] } };
    if (pathname === "/api/characters") return { json: { items: [mine(), ...(state.saved ? [theirs()] : [])] } };
    return null;
  } });
  const shot = async (name) => { assert.ok(await fits(), `${name} fits ${width}px`); if (shots) await page.screenshot({ path: path.join(shots, `share-${name}-${width}.png`) }); };
  const go = (url) => page.goto(origin + url, { waitUntil: "load", timeout: 60000 });

  // The maker: off by default, and on only after the confirmation is ticked by hand.
  await go(`/characters/${MINE}`);
  const toggle = page.getByRole("switch", { name: "다른 작가와 함께 쓰기" });
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  await toggle.click();
  const dialog = page.getByRole("dialog", { name: "이 캐릭터를 공유할까요?" });
  assert.equal(await dialog.getByRole("checkbox").isChecked(), false);
  assert.ok(await dialog.getByRole("button", { name: "공유하기" }).isDisabled());
  await shot("ask");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "공유하기" }).click();
  await page.getByRole("button", { name: "캐릭터 링크 복사" }).waitFor();
  assert.deepEqual(JSON.parse(calls.find((call) => call.path.endsWith("/sharing")).body), { shared: true, rights: true });
  await shot("on");

  // Another creator, with the link: who made it and 담기, nothing to edit.
  await go(`/characters/${THEIRS}`);
  await page.getByRole("link", { name: "달빛작가" }).waitFor();
  for (const name of ["편집", "삭제"]) assert.equal(await page.getByRole("button", { name }).count(), 0);
  assert.equal(await page.getByRole("switch").count(), 0);
  assert.equal(await page.getByRole("link", { name: "포즈 생성" }).count(), 0);
  await shot("theirs");
  await page.getByRole("button", { name: "캐릭터 담기" }).click();
  await page.getByRole("link", { name: "포즈 생성" }).waitFor();

  await go("/characters");
  await page.getByRole("heading", { name: "담은 캐릭터" }).waitFor();
  await page.getByText("원작 달빛작가").waitFor();
  await page.getByText("공유 중").waitFor();
  await shot("list");

  await go("/workshop");
  await page.waitForTimeout(4000);
  await page.getByRole("tab", { name: "캐릭터" }).first().click();
  await page.getByRole("region", { name: "담은 캐릭터" }).getByRole("button", { name: /리아/ }).click();
  await page.waitForTimeout(600);
  await shot("workshop");
  assert.equal(await page.getByRole("region", { name: "담은 캐릭터" }).getByRole("button", { name: /리아/ }).getAttribute("aria-pressed"), "true");

  await go(`/characters/${THEIRS}`);
  await page.getByRole("button", { name: "담은 캐릭터에서 빼기" }).click();
  await page.getByRole("button", { name: "캐릭터 담기" }).waitFor();

  await go(`/characters/${MINE}`);
  await page.getByRole("switch").click();
  await page.waitForFunction(() => document.querySelector("[role=switch]").getAttribute("aria-checked") === "false");
  assert.deepEqual(JSON.parse(calls.filter((call) => call.path.endsWith("/sharing")).at(-1).body), { shared: false });
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`character sharing: ${width}px ok`);
}

/** The window of a public work names the makers, and saves from there. */
async function fromWork(browser, width, height) {
  let saved = false;
  const { context, page, errors, fits } = await openPage(browser, { viewport: { width, height }, api: (pathname) => {
    if (pathname === "/api/feed") return { json: { filters: true, next: null, items: [work] } };
    if (pathname === `/api/characters/${THEIRS}/save`) { saved = true; return { json: {} }; }
    if (pathname === "/api/characters") return { json: { items: [] } };
    if (pathname === `/api/feed/${WORK}`) return { json: { item: { ...work, characters: [{ state: saved ? "saved" : "open", id: THEIRS, name: "리아", image: picture, maker }, { state: "closed", maker }] } } };
    if (pathname.startsWith("/api/compositions/")) return { json: { counts: {} } };
    return null;
  } });
  await page.goto(origin, { waitUntil: "load", timeout: 60000 });
  await page.waitForTimeout(800);
  await page.getByRole("tab", { name: "인기" }).click();
  // By keyboard: on a wide screen the middle of the picture is another button.
  await page.getByRole("button", { name: /비 오는 옥상/ }).first().press("Enter");
  const cast = page.getByRole("region", { name: "등장 캐릭터" });
  await cast.scrollIntoViewIfNeeded();
  await cast.getByText("다른 작가의 캐릭터").waitFor();
  assert.ok(await fits());
  if (shots) await page.screenshot({ path: path.join(shots, `share-work-${width}.png`) });
  await cast.getByRole("button", { name: "리아 담기" }).click();
  await cast.getByText("담았어요").waitFor();
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`character from a work: ${width}px ok`);
}

(async () => {
  const browser = await chromium.launch(launchOptions());
  try {
    for (const [width, height] of [[1280, 860], [390, 844]]) { await run(browser, width, height); await fromWork(browser, width, height); }
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
