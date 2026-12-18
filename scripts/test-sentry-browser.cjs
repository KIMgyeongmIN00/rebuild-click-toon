/* eslint-disable @typescript-eslint/no-require-imports */
// The real browser SDK with an in-memory transport: consent, single start, duplicates, withdrawal.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { SECRET, ON, assertClean, assertNoSdkNetwork, memoryTransport, storage, tick } = require("./sentry-test-kit.cjs");
const { reportingConfig } = require("../lib/observability/config.ts");
const report = require("../lib/observability/report.ts");

test("browser: nothing is sent without consent, one sanitized event with it, none after withdrawal", async () => {
  const browser = require("../lib/observability/browser.ts");
  const sent = [];
  const config = reportingConfig(ON);
  assert.equal(report.hasErrorSink(), false);
  assert.equal(browser.startBrowserErrorReporting(config, { transport: memoryTransport(sent) }), true);
  // A second start is refused, so handlers and the sink are never doubled.
  assert.equal(browser.startBrowserErrorReporting(config, { transport: memoryTransport(sent) }), false);

  const send = (error) => report.reportHandledError({ area: "client", operation: "capture.export", code: "canvas_failed", error });
  assert.equal(send(new Error(SECRET.message)), true);
  storage.set("clicktoon:cookie-consent", "denied");
  send(new Error(SECRET.message));
  storage.set("clicktoon:geo", "KR"); storage.delete("clicktoon:cookie-consent");
  send(new Error(SECRET.message));
  await tick();
  assert.equal(sent.length, 0, "no consent, a refusal, and Korea-without-an-answer all send nothing");

  storage.set("clicktoon:cookie-consent", "granted");
  const failure = new RangeError(SECRET.message);
  send(failure);
  send(failure); // The same error twice is one event.
  await tick();
  assert.equal(sent.length, 1);
  assertClean(sent[0]);
  const [header, items] = sent[0];
  assert.deepEqual(Object.keys(header).sort(), ["event_id", "sdk", "sent_at"]);
  assert.equal(items.length, 1);
  const event = items[0][1];
  assert.deepEqual(Object.keys(event).sort(), ["environment", "event_id", "exception", "fingerprint", "level", "platform", "sdk", "tags", "timestamp"]);
  assert.equal(event.exception.values[0].type, "RangeError");
  assert.equal(event.exception.values[0].value, "client/capture.export (canvas_failed)");
  assert.deepEqual(event.tags, { area: "client", operation: "capture.export", code: "canvas_failed", handled: "yes", runtime: "browser" });
  assert.deepEqual(event.sdk.settings, { infer_ip: "never" });
  assert.equal(event.environment, "test");

  // A report without an Error still arrives, with no stack and no text.
  report.reportHandledError({ area: "client", operation: "share.copy", error: SECRET.message });
  await tick();
  assert.equal(sent.length, 2);
  assertClean(sent[1]);
  assert.equal(sent[1][1][0][1].exception.values[0].type, "HandledFailure");

  storage.set("clicktoon:cookie-consent", "denied");
  send(new SyntaxError(SECRET.message));
  await tick();
  assert.equal(sent.length, 2, "withdrawing consent stops sending without a reload");
  report.setErrorSink(null);
});

test("the SDK never reached the network", () => assertNoSdkNetwork());
