/* eslint-disable @typescript-eslint/no-require-imports */
// One account used from several browsers: a stored analytics denial is lifted only by pressing "allow".
// Runs the real consent modules against a mock account. No Supabase, no Mixpanel.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const ts = require("typescript");

const compile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const CONSENT = compile("lib/analytics/consent.ts");
const SYNC = compile("lib/analytics/account-consent.ts");

function account(value) { return { value, signedIn: true, writes: 0, failWrites: false }; }
/** A page load: fresh module state, storage kept between loads. */
function open(acc, store) {
  const window = { dispatchEvent() {}, localStorage: {
    getItem: (key) => store[key] ?? null, setItem: (key, value) => { store[key] = value; }, removeItem: (key) => { delete store[key]; } } };
  const run = (code, need) => { const exports = {}; new Function("exports", "require", "window", code)(exports, need, window); return exports; };
  const consent = run(CONSENT, require);
  const { syncAccountConsent } = run(SYNC, () => consent);
  const auth = {
    getUser: async () => ({ data: { user: acc.signedIn ? { user_metadata: { analytics_consent: acc.value } } : null }, error: null }),
    updateUser: async ({ data }) => {
      if (acc.failWrites) return { error: new Error("offline") };
      acc.writes += 1; acc.value = data.analytics_consent; return { error: null };
    },
  };
  return { ...consent, sync: () => syncAccountConsent(() => auth) };
}
const KR = () => ({ "clicktoon:geo": "KR" });

test("a denial survives an unanswered browser in Korea and one that remembers an old yes", async () => {
  const acc = account(undefined);
  const phone = open(acc, KR());
  await phone.sync();
  assert.equal(acc.value, true, "domestic default");
  phone.writeConsent("denied"); await phone.sync();
  assert.equal(acc.value, false);
  for (const store of [KR(), { "clicktoon:geo": "US", "clicktoon:cookie-consent": "granted" }]) {
    const other = open(acc, store);
    await other.sync();
    assert.equal(acc.value, false);
    assert.equal(other.analyticsConsented(), false, "the other browser stops too");
  }
});

test("pressing allow lifts the denial, and browsers that followed it follow again", async () => {
  const acc = account(false);
  const phoneStore = KR(), laptopStore = KR();
  await open(acc, phoneStore).sync();
  const laptop = open(acc, laptopStore);
  await laptop.sync();
  laptop.writeConsent("granted"); await laptop.sync();
  assert.equal(acc.value, true);
  const phone = open(acc, phoneStore);
  await phone.sync();
  assert.deepEqual([acc.value, phone.analyticsConsented()], [true, true]);
});

test("a denial made while signed out reaches the account at sign-in; an allow does not override one", async () => {
  const acc = account(true); acc.signedIn = false;
  const browser = open(acc, KR());
  browser.writeConsent("denied"); await browser.sync();
  acc.signedIn = true; await browser.sync();
  assert.equal(acc.value, false);

  const denied = account(false); denied.signedIn = false;
  const other = open(denied, KR());
  other.writeConsent("granted"); await other.sync();
  denied.signedIn = true; await other.sync();
  assert.deepEqual([denied.value, other.analyticsConsented()], [false, false]);
});

test("no answer from abroad is stored as not allowed yet, not as a denial", async () => {
  const acc = account(true);
  await open(acc, { "clicktoon:geo": "US" }).sync();
  assert.equal(acc.value, null);
  await open(acc, KR()).sync();
  assert.equal(acc.value, true);
});

test("rapid allow then deny ends denied, and a failed save is retried", async () => {
  const acc = account(false);
  const browser = open(acc, KR());
  browser.writeConsent("granted"); const first = browser.sync();
  browser.writeConsent("denied"); await Promise.all([first, browser.sync()]);
  assert.deepEqual([acc.value, browser.analyticsConsented()], [false, false]);

  acc.failWrites = true;
  browser.writeConsent("granted"); await browser.sync();
  assert.equal(acc.value, false);
  acc.failWrites = false; await browser.sync();
  assert.equal(acc.value, true);
});

test("a repeated sync writes nothing", async () => {
  const acc = account(undefined); const store = KR();
  await open(acc, store).sync(); await open(acc, store).sync();
  assert.equal(acc.writes, 1);
});
