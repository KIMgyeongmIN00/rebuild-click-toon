/* eslint-disable @typescript-eslint/no-require-imports */
// The catalogue of handled failures that are reported, and that money and job paths stay in it.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { SECRET, assertClean } = require("./sentry-test-kit.cjs");
const { REPORTED_FAILURES } = require("../lib/observability/failures.ts");
const report = require("../lib/observability/report.ts");
const { logFailure } = require("../lib/server/log.ts");

function sources(target) {
  if (fs.statSync(target).isFile()) return [target];
  return fs.readdirSync(target, { recursive: true }).filter((file) => /\.tsx?$/.test(file)).map((file) => path.join(target, file));
}
/** Every scope literal inside logFailure's first argument, including `a ? "x" : "y"`. */
function scopesIn(targets) {
  return targets.flatMap(sources).flatMap((file) =>
    [...fs.readFileSync(file, "utf8").matchAll(/logFailure\(((?:[^,"]*"[^"]*")+)/g)]
      .flatMap(([, argument]) => [...argument.matchAll(/"([^"]+)"/g)].map(([, scope]) => scope)));
}

test("every catalogued failure is a real call and passes the label rules", () => {
  const used = new Set(scopesIn(["app", "lib"]));
  for (const [scope, labels] of REPORTED_FAILURES) {
    assert.ok(used.has(scope), `no logFailure call uses "${scope}"`);
    assert.ok(report.normalizeReport(labels), `invalid labels for "${scope}"`);
  }
});

test("failures on money and job paths are catalogued or listed here as log-only", () => {
  const logOnly = new Set([
    "payments/history", // read
    "generate cleanup", // unused upload
    "concept cleanup", "concept file cleanup", // rejected request's own files
    "jobs index claim failed", "jobs pose-example claim failed", // search indexing, no charge
  ]);
  const scopes = scopesIn(["app/api/payments", "app/api/generate", "app/api/jobs", "app/api/characters/from-concept",
    "app/api/generations/[id]/retry", "lib/jobs", "lib/payments"]);
  assert.ok(scopes.length > 20);
  assert.deepEqual([...new Set(scopes)].filter((scope) => !REPORTED_FAILURES.has(scope) && !logOnly.has(scope)), []);
});

test("a catalogued failure sends fixed labels only, an unlisted one sends nothing", (t) => {
  t.mock.method(console, "error", () => {});
  const seen = [];
  report.setErrorSink((item) => seen.push(item));
  try {
    logFailure("payapp/feedback auto refund failed", new Error(SECRET.message), { orderId: SECRET.userId });
    logFailure("feed", new Error(SECRET.message));
  } finally { report.setErrorSink(null); }
  assert.deepEqual(seen, [{ tags: { area: "payment", operation: "payment.auto_refund", handled: "yes" }, level: "error", handled: true }]);
  assertClean(seen);
});
