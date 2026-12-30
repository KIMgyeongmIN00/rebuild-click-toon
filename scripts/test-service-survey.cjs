/* eslint-disable @typescript-eslint/no-require-imports */
// /api/survey: asking, answering, closing, and an app before bootstrap/0035. The database is a stand-in;
// 0035_..._verify.sql checks when it asks. node --test scripts/test-service-survey.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
let user, answer, calls;
const logs = [];
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "next/server") return { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } };
  if (name === "@/lib/supabase/session") return { getSessionUser: async () => user };
  if (name === "@/lib/supabase/server") return { serverSupabase: () => ({ rpc: async (fn, params) => { calls.push([fn, params]); return { data: null, error: null, ...answer }; } }) };
  if (name === "@/lib/server/log") return { logFailure: (scope) => logs.push(scope) };
  if (name.startsWith("@/")) return load.call(this, path.join(__dirname, "..", name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};
const { POST, PUT, DELETE } = require("../app/api/survey/route.ts");
const put = (body) => PUT({ json: async () => body });
const good = { from: "home", score: 2, reasons: ["speed", "speed", "other"], other: " 느려요 ", opinion: "", device: "mobile" };
test.beforeEach(() => { user = { id: "member", user_metadata: { agreements: { age14: true, terms: true, privacy: true } } }; answer = { data: true }; calls = []; logs.length = 0; });

test("only a signed-in member is asked, answers or closes", async () => {
  user = null;
  assert.deepEqual([(await POST()).status, (await put(good)).status, (await DELETE()).status], [401, 401, 401]);
  assert.deepEqual(calls, []);
});

test("the answer goes in for the session's member with each reason once", async () => {
  assert.deepEqual((await put(good)).body, { saved: true });
  assert.deepEqual(calls, [["submit_service_survey", { p_owner: "member", p_from: "home", p_score: 2, p_reasons: ["speed", "other"], p_other: "느려요", p_opinion: "", p_device: "mobile" }]]);
  await put({ ...good, reasons: ["speed"] });
  assert.equal(calls[1][1].p_other, "", "a typed reason counts only with 기타");
});

test("a bad score, reason, length or extra field is refused before the database", async () => {
  for (const bad of [null, { ...good, score: 0 }, { ...good, score: 6 }, { ...good, score: 2.5 }, { ...good, reasons: ["price"] }, { ...good, opinion: "가".repeat(501) }, { ...good, works: 99 }]) assert.equal((await put(bad)).status, 400);
  assert.deepEqual(calls, []);
});

test("the daily limit answers 429; before 0035 nothing is asked and nothing is logged", async () => {
  answer = { data: false };
  assert.equal((await put(good)).status, 429);
  assert.deepEqual((await POST()).body, { ask: false });
  answer = { error: { code: "PGRST202" } };
  assert.deepEqual((await POST()).body, { ask: false });
  assert.equal((await put(good)).status, 503);
  assert.equal((await DELETE()).status, 200);
  assert.deepEqual(logs, []);
});
