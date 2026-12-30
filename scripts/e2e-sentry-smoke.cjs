/* eslint-disable @typescript-eslint/no-require-imports */
// Offline end-to-end check of error reporting: the built Worker (wrangler dev, local only) and
// a real browser, reporting to a collector this script runs on 127.0.0.1. Nothing leaves the machine.
// Not part of `npm test`. Build first with a loopback DSN, then run:
//   NEXT_PUBLIC_SENTRY_ENABLED=true NEXT_PUBLIC_SENTRY_DSN=http://publickey@127.0.0.1:8977/1 \
//   NEXT_PUBLIC_SENTRY_ENVIRONMENT=test NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:8978 \
//   NEXT_PUBLIC_SUPABASE_ANON_KEY=local-anon-placeholder npm run cf:build
//   node scripts/e2e-sentry-smoke.cjs
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");

const root = path.resolve(__dirname, "..");
const COLLECTOR_PORT = 8977;
const APP_PORT = Number(process.env.SENTRY_SMOKE_PORT || 8791);
const app = `http://127.0.0.1:${APP_PORT}`;
const DSN = `http://publickey@127.0.0.1:${COLLECTOR_PORT}/1`;
const MARKERS = [/SECRET/, /credentials missing/, /sb-access-token/];

const received = [];
function startCollector() {
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      if (request.method === "POST") received.push({ url: request.url, headers: request.headers, body });
      response.writeHead(200, { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" });
      response.end("{}");
    });
  });
  return new Promise((resolve) => server.listen(COLLECTOR_PORT, "127.0.0.1", () => resolve(server)));
}
const from = (sdk) => received.filter((item) => item.url.includes(`sentry_client=sentry.javascript.${sdk}`));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every envelope: header line, then an item header and an event, all within the allowlist. */
function assertEnvelopesClean(items, runtime) {
  for (const item of items) {
    for (const marker of MARKERS) assert.doesNotMatch(item.body, marker);
    assert.equal(item.headers.cookie, undefined);
    assert.doesNotMatch(String(item.headers.referer ?? ""), /\?/);
    const [header, itemHeader, event, ...rest] = item.body.split("\n").filter(Boolean).map((line) => JSON.parse(line));
    assert.deepEqual(rest, []);
    assert.deepEqual(Object.keys(header).sort(), ["event_id", "sdk", "sent_at"]);
    assert.deepEqual(itemHeader, { type: "event" });
    const allowed = ["environment", "event_id", "debug_meta", "exception", "fingerprint", "level", "platform", "release", "sdk", "tags", "timestamp"];
    assert.deepEqual(Object.keys(event).filter((key) => !allowed.includes(key)), []);
    assert.equal(event.environment, "test");
    assert.equal(event.tags.runtime, runtime);
    assert.deepEqual(event.sdk.settings, { infer_ip: "never" });
  }
}

async function startWorker(vars) {
  const args = ["wrangler", "dev", "--port", String(APP_PORT), "--ip", "127.0.0.1", "--show-interactive-dev-session=false"];
  for (const [key, value] of Object.entries(vars)) args.push("--var", `${key}:${value}`);
  const child = spawn("npx", args, { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: "false" }, stdio: "ignore", detached: true });
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try { await fetch(`${app}/api/geo`, { signal: AbortSignal.timeout(5000) }); return child; } catch { await wait(1000); }
  }
  stopWorker(child);
  throw new Error("wrangler dev did not start; run npm run cf:build first");
}
function stopWorker(child) { try { process.kill(-child.pid, "SIGTERM"); } catch { /* already gone */ } }

async function failingRequests() {
  // Without server credentials these throw inside Next: a page render and a route handler.
  const statuses = [];
  for (const target of ["/pricing?token=SECRET_QUERY", "/api/feed?cursor=SECRET_QUERY", "/"]) {
    const response = await fetch(`${app}${target}`, { headers: { cookie: "sb-access-token=SECRET_COOKIE" } });
    await response.arrayBuffer();
    statuses.push(response.status);
  }
  await wait(3000);
  return statuses;
}

async function browserChecks(results) {
  const browser = await chromium.launch(launchOptions());
  try {
    const context = await browser.newContext({ locale: "ko-KR" });
    const local = [`127.0.0.1:${APP_PORT}`, `127.0.0.1:${COLLECTOR_PORT}`];
    const blocked = [];
    await context.route("**/*", (route) => {
      const host = new URL(route.request().url()).host;
      if (local.includes(host)) return route.continue();
      blocked.push(host);
      return route.abort();
    });
    const page = await context.newPage();
    const scripts = [];
    page.on("response", (response) => { if (response.url().endsWith(".js")) scripts.push(response.url()); });
    const crash = (label) => page.evaluate((text) => {
      setTimeout(() => { throw new RangeError(`SECRET_BROWSER_${text}`); }, 0);
      void Promise.reject(new TypeError(`SECRET_REJECTION_${text}`));
    }, label);
    const sdkLoaded = async () => {
      for (const url of scripts) if ((await (await fetch(url)).text()).includes("ClicktoonWireAllowlist")) return true;
      return false;
    };

    // Abroad, no answer yet: nothing may load or be sent. Korea is checked at the end.
    await context.addInitScript(() => { if (!localStorage.getItem("clicktoon:geo")) localStorage.setItem("clicktoon:geo", "US"); });
    await page.goto(`${app}/?token=SECRET_QUERY`, { waitUntil: "load" });
    await wait(1500);
    await crash("no_answer");
    await wait(1500);
    results.browserNoAnswer = from("browser").length;
    results.sdkLoadedBeforeConsent = await sdkLoaded();

    await page.evaluate(() => { localStorage.setItem("clicktoon:cookie-consent", "denied"); window.dispatchEvent(new Event("clicktoon:consent")); });
    await crash("denied");
    await wait(1500);
    results.browserDenied = from("browser").length;
    results.sdkLoadedAfterDenial = await sdkLoaded();

    await page.evaluate(() => { localStorage.setItem("clicktoon:cookie-consent", "granted"); window.dispatchEvent(new Event("clicktoon:consent")); });
    await wait(2500);
    results.sdkLoadedAfterConsent = await sdkLoaded();
    await crash("granted");
    await wait(2000);
    results.browserGranted = from("browser").length;

    await page.evaluate(() => { localStorage.setItem("clicktoon:cookie-consent", "denied"); window.dispatchEvent(new Event("clicktoon:consent")); });
    await crash("withdrawn");
    await wait(1500);
    results.browserAfterWithdrawal = from("browser").length - results.browserGranted;

    await page.evaluate(() => localStorage.setItem("clicktoon:cookie-consent", "granted"));
    await page.reload({ waitUntil: "load" });
    await wait(2500);
    await crash("saved_choice");
    await wait(2000);
    results.browserSavedChoice = from("browser").length - results.browserGranted;

    await page.evaluate(() => { localStorage.removeItem("clicktoon:cookie-consent"); localStorage.setItem("clicktoon:geo", "KR"); });
    await page.reload({ waitUntil: "load" });
    await wait(2500);
    const beforeKorea = from("browser").length;
    await crash("korea_default");
    await wait(2000);
    results.browserKoreaDefault = from("browser").length - beforeKorea;
    await page.getByRole("button", { name: "필수만", exact: true }).click();
    const beforeRefusal = from("browser").length;
    await crash("korea_refused");
    await wait(1500);
    results.browserKoreaRefused = from("browser").length - beforeRefusal;
    results.blockedHosts = [...new Set(blocked)];
  } finally { await browser.close(); }
}

async function main() {
  const results = {};
  const collector = await startCollector();
  let worker;
  try {
    worker = await startWorker({});
    results.offStatuses = await failingRequests();
    results.offEnvelopes = received.length;
    stopWorker(worker); await wait(2000);

    worker = await startWorker({ SENTRY_ENABLED: "true", SENTRY_DSN: DSN, SENTRY_ENVIRONMENT: "test" });
    results.onStatuses = await failingRequests();
    const workerEvents = from("cloudflare");
    results.workerEnvelopes = workerEvents.length;
    results.workerTags = workerEvents.map((item) => JSON.parse(item.body.split("\n")[2]).tags);
    await browserChecks(results);
    results.browserTypes = from("browser").map((item) => JSON.parse(item.body.split("\n")[2]).exception.values[0].type);
  } finally {
    if (worker) stopWorker(worker);
    collector.close();
  }
  console.log(JSON.stringify(results, null, 2));

  assert.equal(results.offEnvelopes, 0, "reporting off sends nothing, even while requests fail");
  assert.deepEqual(results.onStatuses, results.offStatuses, "switching reporting on does not change responses");
  assert.equal(results.workerEnvelopes, 2, "one event per uncaught server error, none for the healthy page");
  assertEnvelopesClean(from("cloudflare"), "worker");
  assert.deepEqual(results.workerTags.map((tags) => [tags.route, tags.operation, tags.handled]), [["/pricing", "render", "no"], ["/api/feed", "route", "no"]]);
  assert.equal(results.browserNoAnswer, 0);
  assert.equal(results.browserDenied, 0);
  assert.equal(results.sdkLoadedBeforeConsent, false, "the SDK chunk is not downloaded before consent");
  assert.equal(results.sdkLoadedAfterDenial, false);
  assert.equal(results.sdkLoadedAfterConsent, true);
  assert.ok(results.browserGranted >= 1, "consent lets uncaught browser errors through");
  assert.equal(results.browserAfterWithdrawal, 0, "withdrawal stops sending without a reload");
  assert.ok(results.browserSavedChoice >= 1, "a saved yes starts reporting on the next load");
  assert.ok(results.browserKoreaDefault >= 1, "Korea reports before a choice");
  assert.equal(results.browserKoreaRefused, 0, "the banner's refusal stops it at once");
  assertEnvelopesClean(from("browser"), "browser");
  console.log("sentry smoke: ok");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
