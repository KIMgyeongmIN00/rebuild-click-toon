/* eslint-disable @typescript-eslint/no-require-imports */
// A page signed in with a made-up session, for browser tests. Every API answer comes from the test
// and nothing reaches the database, the AI or another site.
const path = require("node:path");
require("@next/env").loadEnvConfig(path.join(__dirname, ".."), true, { info() {}, error() {} });

const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
const user = { id: "00000000-0000-4000-8000-00000000000a", aud: "authenticated", role: "authenticated", email: "tester@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const expires = Math.floor(Date.now() / 1000) + 86400;
const session = { access_token: `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, exp: expires, role: "authenticated" })}.c2ln`, refresh_token: "test", token_type: "bearer", expires_in: 86400, expires_at: expires, user };
const quota = { plan: { id: "free", name: "무료", kind: "free", dailyFreeCredits: 3, monthlyCredits: 0, periodEnd: null }, unlimited: false, cost: 20, conceptCost: 10, free: 3, freeRefillAt: null, paid: 0 };

/**
 * `api(path, request)` returns what route.fulfill takes, or null for a 401. `signedIn: false` opens it as a visitor.
 * `locale` is the browser's language; the screens follow it until a language is chosen.
 */
async function openPage(browser, { viewport, api, signedIn = true, init, initArg, locale = "ko-KR" }) {
  const mobile = viewport.width < 500;
  const context = await browser.newContext({ locale, viewport, hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce" });
  const cookie = `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0]}-auth-token=base64-${encode(session)}; path=/`;
  // Set in the page, so the server never sees (or clears) the made-up session.
  if (signedIn) await context.addInitScript((value) => { document.cookie = value; }, cookie);
  await context.addInitScript(() => {
    localStorage.setItem("clicktoon:cookie-consent", "denied");
    localStorage.setItem("clicktoon:workshop-guide-seen", "1");
    for (const id of ["guest", "00000000-0000-4000-8000-00000000000a"]) localStorage.setItem(`clicktoon:photo-intro-seen:${id}`, "1");
  });
  if (init) await context.addInitScript(init, initArg);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errors = [], calls = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route((url) => url.origin !== origin && !["blob:", "data:"].includes(url.protocol), (route) => new URL(route.request().url()).pathname.endsWith("/auth/v1/user")
    ? route.fulfill({ json: user, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } }) : route.abort());
  await page.route((url) => url.origin === origin && url.pathname.startsWith("/api/"), async (route) => {
    const request = route.request(), url = new URL(request.url());
    calls.push({ method: request.method(), path: url.pathname, search: url.search, body: request.postData() ?? "" });
    const answer = await api?.(url.pathname, request, url);
    if (answer) return route.fulfill(answer);
    if (url.pathname === "/api/quota" && signedIn) return route.fulfill({ json: quota });
    return route.fulfill({ status: 401, json: {} });
  });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  return { context, page, errors, calls, fits };
}
module.exports = { openPage, origin, quota, user };
