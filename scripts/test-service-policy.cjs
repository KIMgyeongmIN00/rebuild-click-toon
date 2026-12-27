/* eslint-disable @typescript-eslint/no-require-imports */
// Policy numbers come from the database (0031), not from the screens. node --test scripts/test-service-policy.cjs
// The SQL rules themselves: supabase/bootstrap/0031_service_policy_verify.sql through scripts/sprint-verify-db.cjs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const root = path.join(__dirname, "..");
let answer;
let calls = 0;
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/supabase/server") return { serverSupabase: () => ({ rpc: () => ({ abortSignal: async () => { calls++; return answer(); } }) }) };
  if (name === "@/lib/server/log") return { logFailure: () => {} };
  if (name.startsWith("@/")) return load.call(this, path.join(root, name.slice(2)) + ".ts", ...args);
  return load.call(this, name, ...args);
};
const { readServicePolicy } = require("../lib/server/service-policy.ts");
const { returnHours } = require("../lib/quota.ts");

test("the live policy is read, kept for a minute, and survives a failed or malformed read", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  answer = () => ({ data: null, error: { message: "not applied yet" } });
  assert.deepEqual(await readServicePolicy(), { freeGenerations: 3, freeReturnHours: 24 }, "defaults when it cannot be read");
  answer = () => ({ data: { freeGenerations: 5, freeReturnHours: 12 }, error: null });
  assert.equal((await readServicePolicy()).freeGenerations, 3);
  assert.equal(calls, 1, "one read a minute");
  t.mock.timers.tick(60_001);
  assert.deepEqual(await readServicePolicy(), { freeGenerations: 5, freeReturnHours: 12 });
  for (const broken of [() => ({ data: { freeGenerations: "x" }, error: null }), () => { throw new Error("timeout"); }]) {
    answer = broken;
    t.mock.timers.tick(60_001);
    assert.deepEqual(await readServicePolicy(), { freeGenerations: 5, freeReturnHours: 12 }, "last known values");
  }
});

test("a member's return time follows the database and falls back before 0031", () => {
  assert.equal(returnHours({ freeReturnHours: 6 }), 6);
  assert.equal(returnHours({}), 24);
});

test("no screen or message repeats a policy number", () => {
  // Legal texts stay fixed: changing them needs notice (app/(app)/policy/AGENTS.md).
  // "무료 생성 1회" is allowed: every image takes one free generation.
  const files = ["app", "components", "lib"].flatMap((dir) => fs.readdirSync(path.join(root, dir), { recursive: true }).map((file) => path.join(dir, file)))
    .filter((file) => /\.tsx?$/.test(file) && !file.includes(path.join("app", "(app)", "policy")));
  const found = files.flatMap((file) => fs.readFileSync(path.join(root, file), "utf8").split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .filter((line) => /무료[^"`\d]{0,12}(?!1회)\d+회|\d+시간 뒤|\d+시간이 지나|1시간에 \d+번|\/\d+회|\d+ ?크레딧|\d{2,3},\d{3}원/.test(line))
    .map((line) => `${file}: ${line.trim().slice(0, 90)}`));
  assert.deepEqual(found, []);
});
