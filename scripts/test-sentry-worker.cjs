/* eslint-disable @typescript-eslint/no-require-imports */
// The real Cloudflare SDK with an in-memory transport: off by default, sanitized when on.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { SECRET, DSN, assertClean, assertNoSdkNetwork, memoryTransport, networkCalls, tick } = require("./sentry-test-kit.cjs");
const report = require("../lib/observability/report.ts");

test("worker: off by default, and when on sends only sanitized events", async () => {
  const worker = require("../lib/observability/worker.ts");
  const sent = [];
  const waits = [];
  const ctx = { waitUntil: (promise) => waits.push(promise), passThroughOnException() {} };
  const request = () => new Request(`https://app.invalid/api/jobs/generation?${SECRET.query}`, {
    method: "POST", body: SECRET.body,
    headers: { cookie: SECRET.cookie, authorization: "Bearer SECRET", "x-forwarded-for": "203.0.113.9" },
  });
  let mode = "ok";
  const outbound = [];
  const handler = worker.withErrorReporting({
    marker: "kept",
    async fetch() {
      if (mode === "throw") throw new TypeError(SECRET.message);
      if (mode === "handled") {
        const taken = report.reportHandledError({ area: "queue", operation: "qstash.redeliver", code: "publish_timeout", status: 200, error: new Error(SECRET.message), route: "/api/jobs/[kind]", method: "POST" });
        return new Response(String(taken));
      }
      if (mode === "outbound") {
        await fetch("https://provider.invalid/v1/images", { method: "POST", headers: { authorization: "Bearer SECRET" }, body: SECRET.body });
        outbound.push(networkCalls.at(-1));
      }
      return new Response("ok");
    },
  }, { transport: memoryTransport(sent) });
  assert.equal(handler.marker, "kept");

  // Off: every incomplete setting behaves like no SDK at all.
  for (const env of [{}, { SENTRY_DSN: DSN, SENTRY_ENVIRONMENT: "test" }, { SENTRY_ENABLED: "true", SENTRY_ENVIRONMENT: "test" }, { SENTRY_ENABLED: "true", SENTRY_DSN: DSN }]) {
    mode = "handled";
    assert.equal(await (await handler.fetch(request(), env, ctx)).text(), "false");
    mode = "throw";
    await assert.rejects(() => handler.fetch(request(), env, ctx), TypeError);
  }
  await Promise.allSettled(waits);
  assert.equal(sent.length, 0);
  assert.equal(report.hasErrorSink(), false);

  const env = { SENTRY_ENABLED: "true", SENTRY_DSN: DSN, SENTRY_ENVIRONMENT: "test", SENTRY_RELEASE: "abc123", OPENAI_API_KEY: "SECRET_KEY" };
  mode = "ok";
  assert.equal(await (await handler.fetch(request(), env, ctx)).text(), "ok");
  await Promise.allSettled(waits); await tick();
  assert.equal(sent.length, 0, "a healthy request sends nothing (no sessions, traces or reports)");

  mode = "handled";
  const handled = await handler.fetch(request(), env, ctx);
  assert.equal(handled.status, 200);
  assert.equal(await handled.text(), "true");
  await Promise.allSettled(waits); await tick();
  assert.equal(sent.length, 1);
  assertClean(sent);
  let event = sent[0][1][0][1];
  assert.deepEqual(Object.keys(sent[0][0]).sort(), ["event_id", "sdk", "sent_at"]);
  assert.deepEqual(Object.keys(event).sort(), ["environment", "event_id", "exception", "fingerprint", "level", "platform", "release", "sdk", "tags", "timestamp"]);
  assert.deepEqual(event.tags, { area: "queue", operation: "qstash.redeliver", code: "publish_timeout", status: "200", route: "/api/jobs/[kind]", method: "POST", handled: "yes", runtime: "worker" });
  assert.equal(event.release, "abc123");

  mode = "throw";
  await assert.rejects(() => handler.fetch(request(), env, ctx), TypeError);
  await Promise.allSettled(waits); await tick();
  assert.equal(sent.length, 2);
  assertClean(sent);
  event = sent[1][1][0][1];
  assert.equal(event.exception.values[0].type, "TypeError");
  assert.equal(event.exception.values[0].value, undefined);
  assert.equal(event.exception.values[0].mechanism.handled, false);

  // Calls the app makes to other services carry no tracing headers.
  mode = "outbound";
  await handler.fetch(request(), env, ctx);
  const headers = new Headers(outbound[0][1]?.headers ?? outbound[0][0]?.headers);
  assert.equal(headers.get("sentry-trace"), null);
  assert.equal(headers.get("baggage"), null);
  assert.equal(headers.get("traceparent"), null);
  await Promise.allSettled(waits); await tick();
  assert.equal(sent.length, 2);
  report.setErrorSink(null);
});

test("the SDK never reached the network", () => assertNoSdkNetwork());
