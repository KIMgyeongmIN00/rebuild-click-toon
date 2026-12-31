/* eslint-disable @typescript-eslint/no-require-imports */
// Design system in the browser (DESIGN.md 2·4·8장): squared buttons and inputs, normal letter
// spacing, left-aligned text and a visible focus ring on the sign-in screens, the brand scrim on
// the home feed — at PC width and at 390px. Signs nobody in and submits nothing.
// Start the app first (npm run dev); optionally set TEST_BASE_URL, CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");

const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
const shots = process.env.SCREENSHOT_DIR;
// Chrome reports Tailwind's black as oklab(0 0 0 / a).
const BLACK = /rgba?\(0, 0, 0|oklab\(0 0 0/;
const VIEWPORTS = [{ name: "pc-1280", width: 1280, height: 800 }, { name: "mobile-390", width: 390, height: 844 }];

async function open(browser, viewport, route) {
  const mobile = viewport.width < 500;
  const context = await browser.newContext({ locale: "ko-KR", viewport, hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Nothing leaves the machine: only the local app answers.
  await page.route((url) => url.origin !== origin, (request) => request.abort());
  // Operator examples render only after the last feed page.
  if (route === "/") {
    await page.route((url) => url.origin === origin && url.pathname === "/api/compositions/counts",
      (request) => request.fulfill({ json: { counts: {} } }));
    await page.route((url) => url.origin === origin && url.pathname === "/api/feed",
      (request) => request.fulfill({ json: { items: [], next: null } }));
    await page.route((url) => url.origin === origin && url.pathname === "/api/compositions/popular",
      (request) => request.fulfill({ json: { items: [] } }));
  }
  await page.goto(`${origin}${route}`, { waitUntil: "domcontentloaded", timeout: 60000 });
  return { page, errors, context };
}

const style = (locator, ...props) => locator.evaluate((node, names) => {
  const computed = getComputedStyle(node);
  return Object.fromEntries(names.map((name) => [name, computed[name]]));
}, props);

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function shot(page, name) {
  if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
}

async function login(browser, viewport) {
  const { page, errors, context } = await open(browser, viewport, "/login");
  const google = page.getByRole("button", { name: "Google로 계속하기" });
  await google.waitFor({ timeout: 60000 });
  const email = page.getByLabel("이메일");
  const submit = page.getByRole("button", { name: "이메일로 로그인" });
  const signup = page.getByRole("link", { name: "이메일로 가입하기" });
  const seen = {
    button: await style(google, "borderRadius", "height"),
    input: await style(email, "borderRadius", "height"),
    label: await style(page.locator('label[for="email"]'), "letterSpacing"),
    eyebrow: await style(page.getByText("WELCOME TO CLICKTOON"), "letterSpacing", "textAlign"),
    tagline: await style(page.getByText("상상하던 장면, 클릭으로 시작해요."), "letterSpacing", "color"),
    signupLine: await style(signup.locator(".."), "textAlign"),
    sideways: await sideways(page),
  };
  console.log(`login ${viewport.name}`, JSON.stringify(seen));
  await shot(page, `login-${viewport.name}`);

  assert.equal(seen.button.borderRadius, "6px");
  assert.equal(seen.input.borderRadius, "6px");
  assert.ok(parseFloat(seen.button.height) >= 40 && parseFloat(seen.input.height) >= 40, "touch targets are at least 40px");
  for (const key of ["label", "eyebrow", "tagline"]) assert.equal(seen[key].letterSpacing, "normal", key);
  assert.equal(seen.tagline.color, "rgb(117, 100, 135)", "the tagline reads the accent token");
  assert.ok(["start", "left"].includes(seen.signupLine.textAlign), "the sign-up line is left aligned");
  assert.ok(seen.sideways <= 0, `no sideways scroll (${seen.sideways})`);

  // Keyboard: the fields are reachable in order and show the focus ring.
  await email.focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "password");
  const ring = await style(page.locator("#password"), "boxShadow");
  assert.notEqual(ring.boxShadow, "none", "the focused input shows a ring");
  // An empty form cannot be sent; the reason is the empty fields right above it.
  assert.equal(await submit.isDisabled(), true);
  assert.deepEqual(errors, []);
  await context.close();
}

async function signup(browser, viewport) {
  const { page, errors, context } = await open(browser, viewport, "/signup");
  const submit = page.getByRole("button", { name: "가입하기", exact: true });
  await submit.waitFor({ timeout: 60000 });
  const back = page.getByRole("link", { name: "로그인", exact: true });
  const seen = {
    button: await style(submit, "borderRadius", "height"),
    input: await style(page.locator("#email"), "borderRadius", "height"),
    eyebrow: await style(page.getByText("JOIN CLICKTOON"), "letterSpacing"),
    loginLine: await style(back.locator(".."), "textAlign"),
    sideways: await sideways(page),
  };
  console.log(`signup ${viewport.name}`, JSON.stringify(seen));
  await shot(page, `signup-${viewport.name}`);

  assert.equal(seen.button.borderRadius, "6px");
  assert.equal(seen.input.borderRadius, "6px");
  assert.equal(seen.eyebrow.letterSpacing, "normal");
  assert.ok(["start", "left"].includes(seen.loginLine.textAlign), "the log-in line is left aligned");
  assert.ok(seen.sideways <= 0, `no sideways scroll (${seen.sideways})`);
  // The agreement boxes start unchecked and the test never ticks them.
  assert.equal(await page.locator('input[type="checkbox"]:checked').count(), 0);
  assert.equal(await submit.isDisabled(), true);

  // A mismatch is told in place, under the fields, without sending anything.
  await page.locator("#password").fill("clicktoon-long-password");
  await page.locator("#confirm").fill("clicktoon-long-passwerd");
  await page.locator("#confirm").blur();
  await shot(page, `signup-${viewport.name}-mismatch`);
  assert.ok((await sideways(page)) <= 0, "no sideways scroll with the inline message");
  assert.deepEqual(errors, []);
  await context.close();
}

async function home(browser, viewport) {
  const { page, errors, context } = await open(browser, viewport, "/");
  const badge = page.getByText("운영 예시", { exact: true }).first();
  // Operator examples close the list, after every page of shared works.
  for (let i = 0; i < 60 && !await badge.isVisible(); i += 1) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(1000);
  }
  await badge.waitFor({ timeout: 5000 });
  const card = badge.locator("xpath=ancestor::li[1]");
  const scrim = card.locator("div.pointer-events-none.absolute.inset-0").first();
  const seen = {
    scrim: await style(scrim, "backgroundImage"),
    badge: await style(badge, "backgroundColor", "color"),
    sideways: await sideways(page),
  };
  console.log(`home ${viewport.name}`, JSON.stringify(seen));
  await shot(page, `home-${viewport.name}`);
  if (viewport.width >= 500) {
    await card.hover();
    await page.waitForTimeout(300);
    if (shots) await card.screenshot({ path: path.join(shots, `home-${viewport.name}-card-hover.png`) });
  }

  assert.match(seen.scrim.backgroundImage, /linear-gradient/);
  assert.doesNotMatch(seen.scrim.backgroundImage, BLACK, "the scrim is not black");
  assert.doesNotMatch(seen.badge.backgroundColor, BLACK, "the badge is not black");
  assert.ok(seen.sideways <= 0, `no sideways scroll (${seen.sideways})`);
  assert.deepEqual(errors, []);
  await context.close();
}

async function main() {
  const browser = await chromium.launch(launchOptions({ timeout: 10000 }));
  const failures = [];
  try {
    for (const viewport of VIEWPORTS) {
      for (const [name, check] of [["login", login], ["signup", signup], ["home", home]]) {
        await check(browser, viewport).catch((error) => failures.push(`${name} ${viewport.name}: ${error.message}`));
      }
    }
  } finally {
    await browser.close();
  }
  assert.deepEqual(failures, []);
  console.log("Design system: squared controls, normal spacing, left-aligned sign-in text and the brand scrim at 1280px and 390px.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
