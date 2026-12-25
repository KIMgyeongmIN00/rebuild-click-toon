/* eslint-disable @typescript-eslint/no-require-imports */
// Required agreements: what is asked, what is kept, and that every page leads to the consent screen.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");
let user = null;
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@supabase/ssr") return { createServerClient: () => ({ auth: { getUser: async () => ({ data: { user } }) } }) };
  return load.call(this, name.startsWith("@/") ? path.resolve(__dirname, "..", name.slice(2)) : name, ...args);
};
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);
const { AGREEMENTS, agreementRecord, agreementsToAsk, hasRequiredAgreements } = require("../lib/legal/agreements.ts");
const proxy = require("../proxy.ts").default;
const { NextRequest } = require("next/server");
const ids = (items) => items.map((item) => item.id);
// Saved before versions were recorded.
const OLD = { agreements: { age14: true, terms: true, privacy: true, photo: true }, agreed_at: "2026-12-01T00:00:00Z" };

test("a new account is asked everything, an existing one nothing", () => {
  for (const metadata of [undefined, null, {}, { full_name: "x" }]) {
    assert.deepEqual(ids(agreementsToAsk(metadata)), ["age14", "terms", "privacy", "photo"]);
    assert.equal(hasRequiredAgreements(metadata), false);
  }
  assert.deepEqual(agreementsToAsk(OLD), []);
  assert.equal(hasRequiredAgreements(OLD), true);
  const declinedPhoto = agreementRecord(null, AGREEMENTS, { age14: true, terms: true, privacy: true });
  assert.deepEqual(agreementsToAsk(declinedPhoto), [], "an optional item is not asked again");
  assert.equal(declinedPhoto.agreements.photo, false);
});

test("a changed or added document asks only for itself and keeps earlier answers", () => {
  const changed = AGREEMENTS.map((item) => item.id === "terms" ? { ...item, version: 2 } : item);
  assert.equal(hasRequiredAgreements(OLD, changed), false);
  const asked = agreementsToAsk(OLD, changed);
  assert.deepEqual(ids(asked), ["terms"]);
  const saved = agreementRecord(OLD, asked, { terms: true });
  assert.deepEqual(saved.agreements, OLD.agreements, "the photo consent survives");
  assert.deepEqual(saved.agreement_versions, { terms: 2 });
  assert.equal(hasRequiredAgreements(saved, changed), true);

  const added = [...changed, { id: "marketing-terms", label: "x", href: null, required: true, version: 1 }];
  assert.deepEqual(ids(agreementsToAsk(saved, added)), ["marketing-terms"]);
  assert.equal(hasRequiredAgreements(agreementRecord(OLD, asked, {}), changed), false, "unchecked stays unaccepted");
});

test("without the agreements every page leads to the consent screen; policies stay readable", async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1"; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "fixture";
  const visit = async (target) => (await proxy(new NextRequest(`https://fixture.invalid${target}`))).headers.get("location");
  user = { id: "fixture", user_metadata: {} };
  for (const target of ["/", "/login", "/signup", "/workshop", "/characters", "/pricing", "/gallery", "/me", "/feed/x", "/creators/x"]) {
    assert.equal(await visit(target), `https://fixture.invalid/auth/consent?next=${encodeURIComponent(target)}`, target);
  }
  for (const target of ["/auth/consent", "/policy/terms", "/policy/privacy"]) assert.equal(await visit(target), null, target);
  user = { id: "fixture", user_metadata: OLD };
  assert.equal(await visit("/workshop"), null);
});
