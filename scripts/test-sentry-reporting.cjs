/* eslint-disable @typescript-eslint/no-require-imports */
// Error reporting policy: switches, consent, the field allowlist and the report interface. No SDK, no network.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { SECRET, DSN, ON, assertClean, assertNoSdkNetwork, hostileEvent } = require("./sentry-test-kit.cjs");
const { reportingConfig } = require("../lib/observability/config.ts");
const report = require("../lib/observability/report.ts");
const { sanitizeEvent, restrictEnvelope, createBudget } = require("../lib/observability/sanitize.ts");
const sdkOptions = require("../lib/observability/sdk-options.ts");

test("reporting is off unless enabled, DSN and environment are all valid", () => {
  assert.equal(reportingConfig({}), null);
  assert.equal(reportingConfig({ dsn: DSN, environment: "test" }), null);
  assert.equal(reportingConfig({ enabled: "TRUE", dsn: DSN, environment: "test" }), null);
  assert.equal(reportingConfig({ enabled: "true", environment: "test" }), null);
  assert.equal(reportingConfig({ enabled: "true", dsn: "not a url", environment: "test" }), null);
  assert.equal(reportingConfig({ enabled: "true", dsn: "http://publickey@collector.invalid/1", environment: "test" }), null);
  assert.equal(reportingConfig({ enabled: "true", dsn: "https://collector.invalid/1", environment: "test" }), null);
  assert.equal(reportingConfig({ enabled: "true", dsn: DSN }), null);
  assert.equal(reportingConfig({ enabled: "true", dsn: DSN, environment: "staging-typo" }), null);
  assert.deepEqual(reportingConfig(ON), { dsn: DSN, environment: "test" });
  assert.deepEqual(reportingConfig({ ...ON, environment: "production", release: "abc123" }), { dsn: DSN, environment: "production", release: "abc123" });
  assert.equal(reportingConfig({ ...ON, release: SECRET.message }).release, undefined);
  assert.ok(reportingConfig({ ...ON, dsn: "http://publickey@127.0.0.1:9/1" }));
});

test("source map ids survive only for our own chunks", () => {
  const config = reportingConfig(ON), id = "40ee64d6-3765-84c4-41f3-d801b7767dc5";
  const image = (code_file, debug_id = id) => ({ type: "sourcemap", code_file, debug_id, extra: SECRET.message });
  const event = { ...hostileEvent(), debug_meta: { images: [
    image(`https://app.invalid/_next/static/chunks/abc.js?${SECRET.query}`), image(`https://app.invalid/${SECRET.userId}`),
    image("https://app.invalid/_next/static/chunks/abc.js", SECRET.message), null,
  ] } };
  const safe = sanitizeEvent(event, config, "browser");
  assertClean(safe);
  assert.deepEqual(safe.debug_meta, { images: [{ type: "sourcemap", code_file: "app:///static/chunks/abc.js", debug_id: id }] });
  assert.equal(safe.debug_meta.images[0].code_file, safe.exception.values[0].stacktrace.frames[0].filename);
  assert.deepEqual(sanitizeEvent(safe, config, "browser"), safe);
});

test("an event is rebuilt from the allowlist and nothing else survives", () => {
  const config = reportingConfig({ ...ON, release: "abc123" });
  const safe = sanitizeEvent(hostileEvent(), config, "worker");
  assertClean(safe);
  assert.deepEqual(safe, {
    event_id: "0123456789abcdef0123456789abcdef",
    timestamp: 1766000000.5,
    platform: "javascript",
    level: "error",
    environment: "test",
    release: "abc123",
    exception: { values: [{
      type: "QueueError",
      value: "queue/qstash.redeliver (publish_timeout)",
      mechanism: { type: "report", handled: true },
      stacktrace: { frames: [
        { filename: "app:///static/chunks/abc.js", function: "publish", lineno: 10, colno: 4, in_app: true },
        { filename: "app:///server/chunks/handler.js", lineno: 3 },
      ] },
    }] },
    tags: { area: "queue", operation: "qstash.redeliver", code: "publish_timeout", status: "200", route: "/api/jobs/[kind]", method: "POST", handled: "yes", runtime: "worker" },
    fingerprint: ["{{ default }}", "queue"],
    sdk: { name: "sentry.javascript.browser", version: "11.27.0", settings: { infer_ip: "never" } },
  });
  assert.deepEqual(sanitizeEvent(safe, config, "worker"), safe);
});

test("events without an exception, and non-error events, are dropped", () => {
  const config = reportingConfig(ON);
  assert.equal(sanitizeEvent({ message: SECRET.message }, config, "browser"), null);
  assert.equal(sanitizeEvent({ ...hostileEvent(), type: "transaction" }, config, "browser"), null);
  assert.equal(sanitizeEvent({ ...hostileEvent(), type: "replay_event" }, config, "browser"), null);
  assert.equal(sanitizeEvent(null, config, "browser"), null);
  assert.equal(sanitizeEvent({ exception: { values: [] } }, config, "browser"), null);
  // Unknown class names and unlabeled events keep no free text at all.
  const bare = sanitizeEvent({ exception: { values: [{ type: SECRET.message, value: SECRET.message }] } }, config, "browser");
  assertClean(bare);
  assert.deepEqual(bare.exception.values, [{ type: "Error", mechanism: { type: "generic", handled: true } }]);
  assert.deepEqual(bare.tags, { runtime: "browser" });
});

test("the envelope keeps only error events under a rebuilt header", () => {
  const config = reportingConfig(ON);
  const envelope = [
    { event_id: "f".repeat(32), sent_at: "2026-12-18T00:00:00.000Z", dsn: DSN, sdk: { name: "sentry.javascript.cloudflare", version: "11.27.0" }, trace: { trace_id: "a".repeat(32), transaction: `GET /characters/${SECRET.userId}`, user_id: SECRET.userId } },
    [
      [{ type: "event" }, hostileEvent()],
      [{ type: "session" }, { did: SECRET.userId }],
      [{ type: "attachment", filename: "capture.png" }, SECRET.image],
      [{ type: "client_report" }, { discarded_events: [] }],
      [{ type: "transaction" }, { type: "transaction", transaction: SECRET.message }],
      [{ type: "log" }, { items: [{ body: SECRET.message }] }],
      [{ type: "event" }, { message: SECRET.message }],
    ],
  ];
  restrictEnvelope(envelope, config, "worker");
  assertClean(envelope);
  assert.deepEqual(envelope[0], { event_id: "0123456789abcdef0123456789abcdef", sent_at: "2026-12-18T00:00:00.000Z", sdk: { name: "sentry.javascript.cloudflare", version: "11.27.0" } });
  assert.equal(envelope[1].length, 1);
  assert.deepEqual(envelope[1][0][0], { type: "event" });
  assert.equal(envelope[1][0][1].tags.runtime, "worker");
});

test("a filter that throws drops the event instead of sending the original", () => {
  const config = reportingConfig(ON);
  const poisoned = hostileEvent();
  Object.defineProperty(poisoned, "tags", { get() { throw new Error("filter failure"); } });
  const options = sdkOptions.hardenedOptions(config, { runtime: "browser" });
  assert.equal(options.beforeSend(poisoned), null);

  let hook;
  sdkOptions.wireAllowlistIntegration(config, "browser").setup({ on: (_name, callback) => { hook = callback; } });
  const envelope = [{ dsn: DSN, trace: { user_id: SECRET.userId } }, [[{ type: "event" }, poisoned]]];
  hook(envelope);
  assertClean(envelope);
  assert.deepEqual(envelope[1], []);
  const broken = [{ trace: { user_id: SECRET.userId } }, null];
  Object.defineProperty(broken, 1, { get() { throw new Error("filter failure"); }, set() {}, configurable: true });
  hook(broken);
  assert.deepEqual(broken[0], {});
});

test("the hardened options collect nothing by default", () => {
  const options = sdkOptions.hardenedOptions(reportingConfig(ON), { runtime: "worker" });
  assert.equal(options.defaultIntegrations, false);
  assert.equal(options.sendClientReports, false);
  assert.equal(options.maxBreadcrumbs, 0);
  assert.equal(options.beforeBreadcrumb({ message: SECRET.message }), null);
  assert.deepEqual(options.tracePropagationTargets, []);
  assert.equal(options.tracesSampleRate, undefined);
  assert.equal(options.replaysSessionSampleRate, undefined);
  assert.deepEqual(sdkOptions.NO_DATA_COLLECTION, {
    userInfo: false, cookies: false, httpHeaders: { request: false, response: false }, httpBodies: [],
    urlQueryParams: false, graphQL: { document: false, variables: false }, genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false }, databaseQueryData: false, queues: false, stackFrameVariables: false, frameContextLines: 0,
  });
  // The consent gate is asked for every event.
  let allowed = false;
  const gated = sdkOptions.hardenedOptions(reportingConfig(ON), { runtime: "browser", allowed: () => allowed });
  assert.equal(gated.beforeSend(hostileEvent()), null);
  allowed = true;
  assert.ok(gated.beforeSend(hostileEvent()));
});

test("the budget caps events per window", () => {
  let now = 0;
  const take = createBudget(2, 1000, () => now);
  assert.deepEqual([take(), take(), take()], [true, true, false]);
  now = 1000;
  assert.equal(take(), true);
  const options = sdkOptions.hardenedOptions(reportingConfig(ON), { runtime: "worker", budget: 1 });
  assert.ok(options.beforeSend(hostileEvent()));
  assert.equal(options.beforeSend(hostileEvent()), null);
});

test("reportHandledError drops everything until a sink exists and never throws", () => {
  report.setErrorSink(null);
  assert.equal(report.reportHandledError({ area: "queue", operation: "qstash.redeliver" }), false);
  const seen = [];
  report.setErrorSink((item) => seen.push(item));
  assert.equal(report.reportHandledError({ area: "queue", operation: "qstash.redeliver", code: "publish_timeout", status: 200, level: "warning", error: new TypeError(SECRET.message), route: "/api/jobs/[kind]", method: "post" }), true);
  assert.deepEqual(seen[0].tags, { area: "queue", operation: "qstash.redeliver", handled: "yes", code: "publish_timeout", status: "200", route: "/api/jobs/[kind]", method: "POST" });
  assert.equal(seen[0].level, "warning");
  assert.equal(seen[0].handled, true);
  // Labels that are not stable lowercase names are refused, not cleaned up.
  for (const bad of [
    { area: "billing", operation: "x" },
    { area: "queue", operation: SECRET.message },
    { area: "queue", operation: `job.${SECRET.userId}`.toUpperCase() },
    { area: "queue", operation: "ok", code: SECRET.email },
    { area: "queue" }, null, undefined,
  ]) assert.equal(report.reportHandledError(bad), false);
  assert.equal(seen.length, 1);
  // A concrete path or odd status is left out; the report itself still goes.
  assert.equal(report.reportHandledError({ area: "queue", operation: "ok", route: `/x?${SECRET.query}`, status: 9999, error: SECRET.message }), true);
  assert.deepEqual(seen[1].tags, { area: "queue", operation: "ok", handled: "yes" });
  assert.equal(seen[1].error, undefined);
  report.setErrorSink(() => { throw new Error("sink failure"); });
  assert.equal(report.reportHandledError({ area: "queue", operation: "ok" }), false);

  report.setErrorSink((item) => seen.push(item));
  assert.equal(report.reportRequestError(new Error(SECRET.message), { method: "GET", path: `/x?${SECRET.query}`, headers: { cookie: SECRET.cookie } }, { routePath: "/api/generations/[id]", routeType: "route" }), true);
  assert.deepEqual(seen.at(-1).tags, { area: "request", operation: "route", handled: "no", status: "500", route: "/api/generations/[id]", method: "GET" });
  report.setErrorSink(null);
});

test("the SDK never reached the network", () => assertNoSdkNetwork());

test("stack frames cannot send home directories or a dynamic page path", () => {
  const event = sanitizeEvent({
    tags: { route: "/api/generations/11111111-1111-4111-8111-111111111111" },
    exception: { values: [{ stacktrace: { frames: [
      { filename: "/Users/syntheticmember/app.js" },
      { filename: "https://example.invalid/creators/syntheticmember" },
      { filename: "/build/server/chunks/handler.js" },
    ] } }] },
  }, ON, "browser");
  assert.equal(event.tags.route, undefined);
  assert.deepEqual(event.exception.values[0].stacktrace.frames, [{ filename: "app:///server/chunks/handler.js" }]);
});
