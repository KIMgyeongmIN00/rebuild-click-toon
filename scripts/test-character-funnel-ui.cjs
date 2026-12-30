/* eslint-disable @typescript-eslint/no-require-imports */
// 캐릭터 만들기 screens, start to finish at 1280, 390 and 360: choices, 기타, details, the saved draft,
// the signed-out stop, the finished character, and side/back drawing with a redraw. The session and
// every API answer are made up here; nothing is generated or stored.
// Start the app first (npm run dev); optionally set TEST_BASE_URL, CHROME_PATH and SCREENSHOT_DIR.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");
require("@next/env").loadEnvConfig(path.join(__dirname, ".."), true, { info() {}, error() {} });

const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
const shots = process.env.SCREENSHOT_DIR;
const VIEWPORTS = [{ name: "pc-1280", width: 1280, height: 800 }, { name: "mobile-390", width: 390, height: 844 }, { name: "mobile-360", width: 360, height: 640 }];
const front = path.join(__dirname, "../public/examples/kai.jpg");
const user = { id: "00000000-0000-4000-8000-00000000000a", aud: "authenticated", role: "authenticated", email: "tester@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const expires = Math.floor(Date.now() / 1000) + 86400;
const session = { access_token: `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, exp: expires, role: "authenticated" })}.c2ln`, refresh_token: "test", token_type: "bearer", expires_in: 86400, expires_at: expires, user };
const cookie = `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0]}-auth-token=base64-${encode(session)}; path=/`;
const quota = { plan: { id: "free", name: "무료", kind: "free", dailyFreeCredits: 3, monthlyCredits: 0, periodEnd: null }, unlimited: false, cost: 20, conceptCost: 10, free: 3, freeRefillAt: null, paid: 0 };

async function open(browser, viewport, signedIn) {
  const mobile = viewport.width < 500;
  const context = await browser.newContext({ locale: "ko-KR", viewport, hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce" });
  // Set in the page, so the server never sees (or clears) the made-up session.
  if (signedIn) await context.addInitScript((value) => { document.cookie = value; }, cookie);
  await context.addInitScript(() => localStorage.setItem("clicktoon:cookie-consent", "denied"));
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const seen = { errors: [], posts: [], retries: 0, fail: null };
  page.on("pageerror", (error) => seen.errors.push(error.message));
  await page.route((url) => url.origin !== origin, (route) => new URL(route.request().url()).pathname.endsWith("/auth/v1/user")
    ? route.fulfill({ json: user, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } }) : route.abort());
  await page.route((url) => url.origin === origin && url.pathname.startsWith("/api/"), (route) => {
    const request = route.request(); const { pathname } = new URL(request.url());
    if (request.method() === "POST") seen.posts.push({ pathname, body: request.postDataBuffer()?.toString("utf8") ?? "" });
    if (pathname === "/api/quota") return route.fulfill({ json: quota });
    if (pathname === "/api/characters/from-concept") return seen.fail ? route.fulfill({ status: seen.fail.status, json: seen.fail.json }) : route.fulfill({ status: 202, json: { character: { id: "c1" }, generationId: "g1" } });
    if (pathname.endsWith("/retry")) { seen.retries += 1; return route.fulfill({ status: 202, json: { generationId: "g2", status: "queued" } }); }
    if (pathname.startsWith("/api/generations/")) return route.fulfill({ json: { generation: { status: "done" }, result_url: "/ex-feed/high_five-haru-kai.jpg", retryRemaining: 2 - seen.retries } });
    if (pathname === "/api/characters") return request.method() === "POST" ? route.fulfill({ json: { character: { id: "c2" } } }) : route.fulfill({ json: { items: [] } });
    if (/^\/api\/characters\/c\d$/.test(pathname)) return route.fulfill({ json: { character: { id: "c1", name: "카일", meta: { mainConcept: "기사", proportions: {}, tags: [] }, ref_url: "/examples/kai.jpg", thumb_url: null, side_url: "/examples/ria.jpg", back_url: "/examples/haru.jpg" }, generations: [] } });
    if (/\/(views|adopt-concept)$/.test(pathname)) return route.fulfill({ json: { ok: true } });
    return route.fulfill({ status: 401, json: {} });
  });
  await page.goto(`${origin}/characters/new`, { waitUntil: "load", timeout: 60000 });
  const shot = (name) => shots && page.screenshot({ path: path.join(shots, `funnel-${name}-${viewport.name}.png`) });
  const fits = async (where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${where}: no sideways scroll`);
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  return { context, page, seen, shot, fits, button };
}
const visible = (locator) => locator.waitFor({ state: "visible" });

async function create(browser, viewport) {
  const { context, page, seen, shot, fits, button } = await open(browser, viewport, true);
  const pick = (name) => page.getByRole("radio", { name, exact: true }).first().click();
  await visible(page.getByRole("heading", { name: "새 캐릭터를 어떻게 만들까요?" }));
  await fits("start"); await shot("start");
  await button("고르기 시작").click();
  await button("다음").click();
  await visible(page.getByText("성별과 연령대를 골라 주세요."));
  await pick("남성"); await pick("20대");
  await fits("basics"); await shot("basics");
  await button("다음").click();
  await pick("판타지"); await pick("기사");
  // 기타: opens on the input, Escape leaves it, Enter adds the value in place of the pick.
  await button("직업 직접 입력").click();
  const typed = page.getByRole("textbox", { name: "직업 직접 입력" });
  await visible(typed);
  assert.equal(await typed.evaluate((node) => node === document.activeElement), true);
  await page.keyboard.press("Escape");
  await typed.waitFor({ state: "detached" });
  await button("직업 직접 입력").click();
  await typed.fill("드래곤 조련사"); await shot("custom");
  await page.keyboard.press("Enter");
  assert.equal(await page.getByRole("radio", { name: "기사", exact: true }).getAttribute("aria-checked"), "false");
  await button("직업 디테일 적기").click();
  await page.getByRole("textbox", { name: "직업 디테일" }).fill("어린 용과 함께 다님");
  await fits("genre"); await shot("genre");
  // The answers and the step survive a reload.
  await page.reload({ waitUntil: "load" });
  await visible(page.getByRole("heading", { name: "어떤 이야기에 나오나요?" }));
  assert.equal(await page.getByRole("textbox", { name: "직업 디테일" }).inputValue(), "어린 용과 함께 다님");
  await button("다음").click();
  await pick("짧음"); await pick("은색"); await button("흉터").click();
  await page.getByLabel("원하는 그림체 넣기").setInputFiles(front);
  await visible(page.getByRole("img", { name: "원하는 그림체 1" }));
  await fits("looks"); await shot("looks");
  await button("다음").click();
  await visible(page.getByRole("radio", { name: /^판금 갑옷/ }));
  // Another genre brings other clothes; the typed job stays.
  await button("2단계 장르·직업로 돌아가기").click();
  await pick("오피스");
  await visible(page.getByRole("radio", { name: "드래곤 조련사 고치기" }));
  await button("다음").click(); await button("다음").click();
  await visible(page.getByRole("radio", { name: /^정장 수트/ }));
  assert.equal(await page.getByRole("radio", { name: /^판금 갑옷/ }).count(), 0);
  await page.getByRole("radio", { name: /^셔츠와 슬랙스/ }).click(); await button("사원증").click();
  await fits("clothes"); await shot("clothes");
  await button("다음").click();
  await button("차가운").click();
  const submit = button("캐릭터 만들기 · 무료 생성 1회");
  await submit.click();
  await visible(page.getByText("이름을 입력해 주세요."));
  await page.getByLabel("이름", { exact: true }).fill("카일");
  await fits("finish"); await shot("finish");
  // A refusal stays on the step with every answer kept.
  seen.fail = { status: 402, json: { code: "QUOTA_EXCEEDED" } };
  await submit.click();
  await visible(page.getByRole("alert").filter({ hasText: "무료 생성은" }));
  assert.equal(await page.getByLabel("이름", { exact: true }).inputValue(), "카일");
  seen.fail = null;
  await submit.click();
  await visible(page.getByRole("heading", { name: "카일 캐릭터가 준비됐어요" }));
  await fits("done"); await shot("done");
  assert.equal(await page.getByRole("link", { name: "포즈 작업실에서 바로 쓰기" }).getAttribute("href"), "/workshop?character=c1");
  const sent = seen.posts.filter(({ pathname }) => pathname.endsWith("from-concept")).at(-1).body;
  for (const part of ["create", "드래곤 조련사", "어린 용과 함께 다님", "오피스", "사원증", 'name="style"']) assert.ok(sent.includes(part), part);
  assert.ok(!sent.includes("판금 갑옷") && seen.posts.some(({ pathname }) => pathname.endsWith("adopt-concept")));
  assert.equal(await page.evaluate(() => localStorage.getItem("clicktoon:character-draft")), null);
  assert.deepEqual(seen.errors, []);
  await context.close();
}

async function importing(browser, viewport) {
  const { context, page, seen, shot, fits, button } = await open(browser, viewport, true);
  await button("그림 올리기").click();
  await button("옆·뒤 만들기 · 무료 생성 1회").click();
  await visible(page.getByText("앞 그림을 올려 주세요."));
  await page.getByLabel("앞 그림 올리기").setInputFiles(front);
  assert.equal(await page.getByText("앞 그림을 올려 주세요.").count(), 0, "the message leaves once it is answered");
  await page.getByLabel("이름", { exact: true }).fill("카일");
  await fits("import"); await shot("import");
  await button("옆·뒤 만들기 · 무료 생성 1회").click();
  await visible(page.getByRole("heading", { name: "옆·뒤 모습이 원하는 캐릭터가 맞나요?" }));
  const source = (name) => page.getByRole("img", { name }).getAttribute("src");
  const side = await source("옆 모습"), back = await source("뒤 모습");
  assert.notEqual(side, back);
  await button("뒤 다시 만들기").click();
  await visible(page.getByText("다시 만들기는 1번 더 할 수 있어요."));
  assert.equal(await source("옆 모습"), side, "only the asked side changes");
  assert.notEqual(await source("뒤 모습"), back);
  await fits("check"); await shot("check");
  // Leaving and coming back continues the charged job.
  await page.reload({ waitUntil: "load" });
  await visible(page.getByRole("heading", { name: "옆·뒤 모습이 원하는 캐릭터가 맞나요?" }));
  await page.getByLabel("옆 직접 올리기").setInputFiles(front);
  await button("맞아요, 이대로 등록").click();
  await page.waitForURL("**/characters/c1");
  await visible(page.getByRole("img", { name: "카일 옆모습" })); await fits("detail"); await shot("detail");
  assert.equal(seen.posts.filter(({ pathname }) => pathname.endsWith("from-concept")).length, 1, "charged once");
  // All three pictures: registered as they are, nothing generated.
  await page.goto(`${origin}/characters/new`, { waitUntil: "load" });
  await button("그림 올리기").click();
  for (const label of ["앞", "옆", "뒤"]) await page.getByLabel(`${label} 그림 올리기`).setInputFiles(front);
  await page.getByLabel("이름", { exact: true }).fill("리아");
  await button("캐릭터 등록").click();
  await page.waitForURL("**/characters/c2");
  assert.equal(seen.posts.filter(({ pathname }) => pathname.endsWith("from-concept")).length, 1);
  assert.deepEqual(seen.errors, []);
  await context.close();
}

async function signedOut(browser, viewport) {
  const { context, page, seen, button } = await open(browser, viewport, false);
  await button("그림 올리기").click();
  await visible(page.getByText("그림을 올리려면 로그인해 주세요"));
  await button("이전").click();
  await button("고르기 시작").click();
  const pick = (name) => page.getByRole("radio", { name }).first().click();
  await pick("여성"); await pick("10대"); await button("다음").click();
  await pick("학원"); await button("다음").click();
  await pick("단발"); await button("다음").click();
  await pick(/^교복/); await button("다음").click();
  await page.getByLabel("이름", { exact: true }).fill("리아");
  await page.getByLabel("전체 참고 이미지 넣기").setInputFiles(front);
  await visible(page.getByText("참고 이미지는 다시 넣어 주세요."));
  await button("로그인하고 만들기").click();
  await page.waitForURL("**/login?next=/characters/new");
  assert.deepEqual(seen.posts.filter(({ pathname }) => pathname.startsWith("/api/characters")), []);
  assert.ok(await page.evaluate(() => localStorage.getItem("clicktoon:character-draft").includes("리아")), "the answers wait for the sign-in");
  await context.close();
}

(async () => {
  const browser = await chromium.launch(launchOptions());
  try {
    for (const viewport of VIEWPORTS) await Promise.all([create(browser, viewport), importing(browser, viewport)]);
    await signedOut(browser, VIEWPORTS[1]);
    console.log("character funnel UI: ok");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
