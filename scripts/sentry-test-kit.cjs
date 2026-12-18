/* eslint-disable @typescript-eslint/no-require-imports */
// Shared setup for scripts/test-sentry-*.cjs (no `test-` prefix, so `npm test` does not run it alone).
// Loads the TypeScript modules, plants synthetic markers and replaces global fetch so that
// nothing in those tests opens a network connection.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

process.chdir(path.resolve(__dirname, ".."));
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return originalResolve.call(this, name.startsWith("@/") ? path.resolve(name.slice(2)) : name, ...args);
};
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } },
).outputText, filename);

// Synthetic markers standing in for everything that must never be sent.
const SECRET = {
  message: "SECRET_MESSAGE 그려줘 synthetic prompt",
  email: "synthetic.person@example.test",
  userId: "11111111-2222-4333-8444-555555555555",
  cookie: "sb-access-token=SECRET_COOKIE",
  query: "paymentKey=SECRET_QUERY",
  body: "SECRET_BODY",
  image: "data:image/png;base64,SECRETIMAGE",
  home: "/Users/secretname",
  local: "SECRET_LOCAL",
};
const MARKERS = [/SECRET/, /synthetic/, /11111111-2222/, /secretname/, /example\.test/, /그려줘/, /sb-access-token/];
function assertClean(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  for (const marker of MARKERS) assert.doesNotMatch(text, marker);
}

const DSN = "https://publickey@collector.invalid/1";
const ON = { enabled: "true", dsn: DSN, environment: "test" };

// Browser globals, present before the browser SDK loads.
const storage = new Map();
const listeners = new Map();
global.window = globalThis;
globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) };
globalThis.addEventListener = (type, listener) => listeners.set(type, listener);
globalThis.removeEventListener = () => undefined;
globalThis.dispatchEvent = () => true;
globalThis.document = { addEventListener() {}, removeEventListener() {}, visibilityState: "visible", cookie: SECRET.cookie };
globalThis.location = { href: `https://app.invalid/characters/${SECRET.userId}?${SECRET.query}`, pathname: `/characters/${SECRET.userId}`, search: `?${SECRET.query}`, origin: "https://app.invalid" };

const networkCalls = [];
global.fetch = async (...args) => { networkCalls.push(args); return new Response("{}"); };


/** A transport that only remembers what it was asked to send. */
function memoryTransport(sent) {
  return () => ({
    send: async (envelope) => { sent.push(JSON.parse(JSON.stringify(envelope))); return { statusCode: 200 }; },
    flush: async () => true,
  });
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

function hostileEvent() {
  return {
    event_id: "0123456789abcdef0123456789abcdef",
    timestamp: 1766000000.5,
    level: "error",
    message: SECRET.message,
    logentry: { message: SECRET.message },
    transaction: `GET /characters/${SECRET.userId}`,
    server_name: "secretname-macbook",
    user: { id: SECRET.userId, email: SECRET.email, ip_address: "203.0.113.9" },
    request: { url: `https://app.invalid/x?${SECRET.query}`, query_string: SECRET.query, cookies: SECRET.cookie, data: SECRET.body, headers: { cookie: SECRET.cookie, authorization: "Bearer SECRET" } },
    extra: { prompt: SECRET.message, image: SECRET.image },
    contexts: { state: { body: SECRET.body }, trace: { trace_id: "a".repeat(32) } },
    breadcrumbs: [{ category: "fetch", data: { url: `/api/x?${SECRET.query}` } }],
    tags: {
      area: "queue", operation: "qstash.redeliver", code: "publish_timeout", status: 200, handled: "yes",
      route: "/api/jobs/[kind]", method: "POST",
      user_id: SECRET.userId, url: `/x?${SECRET.query}`,
    },
    fingerprint: ["{{ default }}", "queue", SECRET.message],
    exception: { values: [{
      type: "QueueError", value: SECRET.message,
      mechanism: { type: "report", handled: true, data: { prompt: SECRET.message } },
      stacktrace: { frames: [
        { filename: `https://app.invalid/_next/static/chunks/abc.js?${SECRET.query}`, function: "publish", lineno: 10, colno: 4, in_app: true, vars: { prompt: SECRET.local }, context_line: SECRET.local, pre_context: [SECRET.local], abs_path: `${SECRET.home}/app.js` },
        { filename: `${SECRET.home}/project/.next/server/chunks/handler.js`, function: SECRET.message, lineno: 3 },
        { filename: `/x/${SECRET.message}/y.js` },
      ] },
    }] },
    sdk: { name: "sentry.javascript.browser", version: "11.27.0", packages: [{ name: SECRET.message }], settings: { infer_ip: "auto" } },
    sdkProcessingMetadata: { normalizedRequest: { cookies: SECRET.cookie } },
  };
}

/** Fails if the SDK itself called fetch (the app's own stubbed calls go to provider.invalid). */
function assertNoSdkNetwork() {
  assert.deepEqual(networkCalls.filter(([target]) => !String(target?.url ?? target).startsWith("https://provider.invalid/")), []);
}

module.exports = { SECRET, DSN, ON, assertClean, assertNoSdkNetwork, hostileEvent, memoryTransport, networkCalls, storage, tick };
