/* eslint-disable @typescript-eslint/no-require-imports */
// The language of the screens: the browser's on the first visit, the choice in the profile menu after
// that, and what stays when it changes. Every answer is made up. Start the app first (npm run dev);
// optionally set TEST_BASE_URL, CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");
const { openPage, origin } = require("./made-up-session.cjs");

const shots = process.env.SCREENSHOT_DIR;
const REGISTERED = [...require("node:fs").readFileSync(path.join(__dirname, "../lib/legal/business.ts"), "utf8").matchAll(/(?:legalName|representative|mailOrderNumber|address): "([^"]+)"/g)].map((match) => match[1]);
const picture = "/ex-feed/high_five-haru-kai.jpg";
const api = (pathname) => {
  if (pathname === "/api/payments/payapp/status") return { json: { enabled: true, signedIn: true, active: null } };
  if (pathname === "/api/drawing-styles") return { json: { available: true, items: [] } };
  if (pathname === "/api/characters") return { json: { items: [{ id: "aaaaaaaa-0000-4000-8000-000000000001", name: "Mina", image_url: picture, front_url: picture, tags: [], created_at: "2026-12-30T00:00:00Z" }] } };
  return null;
};
/** Korean still on the screen. Names of languages and what a member types ("탈퇴") are Korean on purpose;
 * the cards of the home carry titles their members wrote; the policies name the business as it is registered. */
const korean = (page) => page.evaluate((registered) => {
  const home = location.pathname === "/";
  const found = new Set();
  const seen = (node) => !node.closest(`[lang=ko]:not(html), script, style, nextjs-portal${home ? ", main li" : ""}`);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) if (/[가-힣]/.test(walker.currentNode.data) && seen(walker.currentNode.parentElement)) found.add(walker.currentNode.data.trim());
  for (const node of document.querySelectorAll("[aria-label], [title], [placeholder], [alt]")) for (const name of ["aria-label", "title", "placeholder", "alt"])
    if (/[가-힣]/.test(node.getAttribute(name) ?? "") && seen(node)) found.add(`${name}: ${node.getAttribute(name)}`);
  return [...found].filter((text) => text !== "탈퇴" && /[가-힣]/.test(registered.reduce((left, name) => left.replaceAll(name, ""), text)));
}, REGISTERED);

// 내 작품, 마이페이지 and the screens after a payment are not here: the server sends a made-up session to the login page.
const SCREENS = [["home", "/"], ["characters", "/characters"], ["new", "/characters/new"], ["workshop", "/workshop"], ["styles", "/my-styles"], ["style", "/my-styles/new"],
  ["create", "/characters/new", 0], ["import", "/characters/new", 1],
  ...[1, 2, 3, 4].map((step) => [`step${step + 1}`, "/characters/new", undefined, step])];

const VISITOR = [["login", "/login"], ["signup", "/signup"], ["home", "/"], ["workshop", "/workshop"]];
const LEGAL = [...["terms", "privacy", "refund", "cookies", "photo"].map((name) => [name, `/policy/${name}`]), ["pricing", "/pricing"]];

async function screens(browser, locale, width, height, signedIn = true, list = signedIn ? SCREENS : VISITOR) {
  const { context, page, errors, fits } = await openPage(browser, { viewport: { width, height }, api, locale, signedIn });
  const left = [];
  for (const [name, url, choice, step] of list) {
    // The later steps of a new character, with something picked in each.
    if (step) await page.evaluate((at) => localStorage.setItem("clicktoon:character-draft", JSON.stringify({ step: at, creation: { gender: { picks: ["여성"], custom: [] }, age: { picks: ["20대"], custom: [] }, genre: { picks: ["판타지"], custom: [] }, job: { picks: ["기사"], custom: [] }, hair: { picks: ["단발"], custom: [] }, hairColor: { picks: ["은색"], custom: [] }, outfit: { picks: ["판금 갑옷"], custom: [] } }, name: "", note: "" })), step);
    await page.goto(`${origin}${url}`, { waitUntil: "load", timeout: 60000 });
    await page.waitForFunction((lang) => document.documentElement.lang === lang, locale.slice(0, 2));
    await page.waitForTimeout(name === "workshop" ? 4000 : 900);
    // The two ways to make a character: the first and the second button of the first screen.
    if (choice !== undefined) { await page.locator("main button").nth(choice).click(); await page.waitForTimeout(400); }
    const texts = await korean(page);
    assert.equal(new URL(page.url()).pathname, url, `${name}: the screen that was asked for`);
    if (name === "workshop") assert.ok(await page.locator("[data-gizmo-bar]").evaluate((bar) => { const box = bar.getBoundingClientRect(); return box.left >= 0 && box.right <= window.innerWidth; }), `${locale}: the mode bar fits`);
    if (texts.length) left.push([name, texts]);
    if (shots) await page.screenshot({ path: path.join(shots, `lang-${locale.slice(0, 2)}-${name}-${width}.png`) });
    assert.ok(await fits(), `${locale} ${name} fits ${width}px`);
  }
  assert.deepEqual(left, [], `${locale} ${width}: nothing is left in Korean`);
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`language screens: ${locale} ${width}px ${signedIn ? "member" : "visitor"} ok`);
}

async function choosing(browser, width, height) {
  const { context, page, errors } = await openPage(browser, { viewport: { width, height }, api });
  const saved = [];
  await page.route((url) => url.pathname.endsWith("/auth/v1/user"), async (route) => {
    if (route.request().method() === "PUT" && "language" in route.request().postDataJSON().data) saved.push(route.request().postDataJSON());
    await route.fulfill({ json: { id: "00000000-0000-4000-8000-00000000000a", aud: "authenticated", email: "tester@example.com", app_metadata: {}, user_metadata: saved.at(-1)?.data ?? {}, created_at: "2026-01-01T00:00:00Z" }, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version", "access-control-allow-methods": "GET, PUT" } });
  });
  await page.goto(`${origin}/characters/new`, { waitUntil: "load", timeout: 60000 });
  await page.getByRole("button", { name: /고르기 시작/ }).click();
  await page.getByRole("radio", { name: "여성" }).click();
  await page.getByRole("button", { name: "프로필 메뉴" }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  await page.getByRole("radio", { name: "Female" }).waitFor();
  assert.equal(await page.getByRole("radio", { name: "Female" }).getAttribute("aria-checked"), "true", "what was picked stays");
  await page.waitForFunction(() => document.documentElement.lang === "en");
  await page.waitForTimeout(500);
  assert.deepEqual(saved.map((item) => item.data), [{ language: "en" }], "kept with the account");
  await page.reload({ waitUntil: "load" });
  // The draft is picked up again, in the chosen language.
  await page.getByRole("radio", { name: "Female" }).waitFor();
  await page.getByRole("button", { name: "Profile menu" }).click();
  await page.getByRole("menuitemradio", { name: "日本語" }).click();
  await page.getByRole("radio", { name: "女性" }).waitFor();
  await page.goto(`${origin}/login`, { waitUntil: "load" });
  await page.getByRole("heading", { name: "おかえりなさい" }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`language choice: ${width}px ok`);
}

/** The first visit follows the browser, whatever it lists; a choice made before wins over it. */
async function detecting(browser) {
  const headings = { ko: "이용약관", en: "Terms of service", ja: "利用規約" };
  const visit = async (options, wanted, note, cookie) => {
    const context = await browser.newContext(options);
    if (cookie) await context.addCookies([{ name: "clicktoon-locale", value: cookie, url: origin }]);
    const page = await context.newPage();
    // The server alone decides: the page is already in the language before any script runs.
    const html = await (await page.goto(`${origin}/policy/terms`, { waitUntil: "domcontentloaded", timeout: 60000 })).text();
    assert.ok(html.includes(`tracking-tight">${headings[wanted]}</h1>`), `${note}: the server's page is ${wanted}`);
    await page.waitForFunction((lang) => document.documentElement.lang === lang, wanted);
    assert.equal(await page.locator("h1").innerText(), headings[wanted], note);
    await context.close();
  };
  for (const [locale, wanted] of [["ko-KR", "ko"], ["en-US", "en"], ["en-GB", "en"], ["ja-JP", "ja"], ["fr-FR", "en"], ["zh-CN", "en"]]) await visit({ locale }, wanted, locale);
  // What Chrome sends when several languages are set, in the order the person put them.
  for (const [header, wanted] of [["zh-CN,zh;q=0.9,ja;q=0.8,en;q=0.7", "ja"], ["ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7", "ko"], ["en-US,en;q=0.9,ko;q=0.8", "en"]]) await visit({ extraHTTPHeaders: { "Accept-Language": header } }, wanted, header);
  await visit({ locale: "en-US" }, "ja", "the choice wins over the browser", "ja");
  await visit({ locale: "ja-JP" }, "ja", "a broken choice is ignored", "xx");
  console.log("language detection: ok");
}

/** The payment confirmation, and the agreements an account is asked for. Nothing is ticked and nothing is paid. */
async function paying(browser, locale) {
  const { context, page, errors, calls, fits } = await openPage(browser, { viewport: { width: 390, height: 844 }, api, locale });
  await page.goto(`${origin}/pricing`, { waitUntil: "load", timeout: 60000 });
  await page.getByRole("button", { name: { en: "Buy", ja: "購入する" }[locale.slice(0, 2)], exact: true }).first().click();
  await page.getByRole("dialog").waitFor();
  assert.deepEqual(await korean(page), [], `${locale}: the payment confirmation`);
  assert.ok(await page.getByRole("dialog").getByRole("button").last().isDisabled(), "no payment before agreeing");
  if (shots) await page.screenshot({ path: path.join(shots, `lang-${locale.slice(0, 2)}-pay-390.png`) });
  assert.ok(await fits());
  await page.goto(`${origin}/auth/consent`, { waitUntil: "load", timeout: 60000 });
  await page.getByRole("checkbox").first().waitFor();
  assert.deepEqual(await korean(page), [], `${locale}: the agreements`);
  assert.equal(await page.getByRole("checkbox", { checked: true }).count(), 0);
  if (shots) await page.screenshot({ path: path.join(shots, `lang-${locale.slice(0, 2)}-consent-390.png`) });
  assert.ok(await fits());
  assert.deepEqual(calls.filter((call) => call.method === "POST" && call.path.startsWith("/api/payments")), []);
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`language payment and agreements: ${locale} ok`);
}

// All parts, or only the ones named: node scripts/test-language-ui.cjs en-390 choose
const PARTS = {
  "en-390": (browser) => screens(browser, "en-US", 390, 844), "en-1280": (browser) => screens(browser, "en-US", 1280, 860), "ja-390": (browser) => screens(browser, "ja-JP", 390, 844),
  visitor: async (browser) => { await screens(browser, "en-US", 390, 844, false); await screens(browser, "ja-JP", 390, 844, false); },
  detect: detecting, "pay-en": (browser) => paying(browser, "en-US"), "pay-ja": (browser) => paying(browser, "ja-JP"),
  "legal-en": async (browser) => { await screens(browser, "en-US", 390, 844, false, LEGAL); await screens(browser, "en-US", 1280, 860, false, LEGAL); },
  "legal-ja": async (browser) => { await screens(browser, "ja-JP", 390, 844, false, LEGAL); await screens(browser, "ja-JP", 1280, 860, false, LEGAL); },
  choose: async (browser) => { await choosing(browser, 1280, 860); await choosing(browser, 390, 844); },
};

(async () => {
  const browser = await chromium.launch(launchOptions());
  try {
    const picked = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(PARTS);
    await Promise.all(picked.map((name) => PARTS[name](browser)));
  } catch (error) { console.error(error); process.exitCode = 1; }
  // A page left open by a failed part can keep Chrome from closing.
  await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 5000))]);
  process.exit();
})();
