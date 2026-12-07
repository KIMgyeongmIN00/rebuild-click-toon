/* eslint-disable @typescript-eslint/no-require-imports */
// Developer failure logs and the retry coverage that replaced the SDK's own retries.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const { describeError, redact } = require("../lib/server/log.ts");
const { withRetry } = require("../lib/providers/retry.ts");
const OpenAI = require("openai");
const { z } = require("zod");

test("failure logs keep the cause and drop keys, emails, image data and signed queries", () => {
  const text = redact("key sk-proj-abcdef123456 for a.b@example.com at https://x.test/o?token=abc data:image/png;base64,iVBORw0KGgo=");
  assert.equal(text, "key [key] for [email] at https://x.test/o?[query] [data-url]");
  const out = describeError(Object.assign(new Error("upstream said no"), { status: 429, code: "rate_limit", request_id: "req_1" }));
  assert.deepEqual([out.message, out.status, out.code, out.requestId], ["upstream said no", 429, "rate_limit", "req_1"]);
  assert.ok(Array.isArray(out.at));
  assert.equal(describeError({ message: "duplicate key", code: "23505", details: "Key (nickname)=(secret)" }).details, undefined);
});

test("a schema failure names the failing path without the received value", () => {
  const error = z.object({ camera: z.object({ fov: z.number() }) }).safeParse({ camera: { fov: "private value" } }).error;
  const out = describeError(error);
  assert.match(out.message, /^camera\.fov: /);
  assert.doesNotMatch(out.message, /private value/);
});

test("timeouts and conflicts are still tried three times", async (t) => {
  t.mock.method(console, "warn", () => {});
  for (const make of [() => new OpenAI.APIConnectionTimeoutError(), () => OpenAI.APIError.generate(409, {}, "conflict", new Headers())]) {
    let attempts = 0;
    await assert.rejects(withRetry("x", async () => { attempts += 1; throw make(); }, { baseDelayMs: 1 }));
    assert.equal(attempts, 3);
  }
});
