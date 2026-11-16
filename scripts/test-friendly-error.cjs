/* eslint-disable @typescript-eslint/no-require-imports */
// User-facing error copy: node --test scripts/test-friendly-error.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { FRIENDLY, FriendlyError, friendlyGenerationFailure, friendlyMessage, friendlyResponseError } = require("../lib/ui/friendly-error.ts");

const developerText = /[A-Za-z]{4,}|\b\d{3}\b|undefined|null|api|\{|\}/;

test("every message is written for users: Korean, no status codes, English or identifiers", () => {
  for (const [key, message] of Object.entries(FRIENDLY)) {
    assert.match(message, /[가-힣]/, key);
    // JPEG/PNG/WebP and "AI" are product words users know.
    assert.doesNotMatch(message.replace(/JPEG|PNG|WebP|AI|MB/g, ""), developerText, key);
  }
});

test("stored provider errors never reach the screen", () => {
  const raw = "OpenAI gpt-image-2: 401 Incorrect API key provided: sk-inval***test. You can find your API key at https://platform.openai.com";
  assert.equal(friendlyGenerationFailure(raw), FRIENDLY.busy);
  assert.equal(friendlyGenerationFailure("Your request was rejected as a result of our safety system"), FRIENDLY.contentBlocked);
  assert.equal(friendlyGenerationFailure("시간 초과 — 워커 응답 없음 (backstop reaper)"), FRIENDLY.timedOut);
  assert.equal(friendlyGenerationFailure(null), FRIENDLY.busy);
});

test("generation responses map by status and code, not by the server's text", () => {
  assert.equal(friendlyResponseError("generation", 401), FRIENDLY.login);
  assert.equal(friendlyResponseError("generation", 409, "GENERATION_IN_PROGRESS"), FRIENDLY.inProgress);
  assert.equal(friendlyResponseError("generation", 429, "HOURLY_GENERATION_LIMIT"), FRIENDLY.hourlyGeneration);
  assert.equal(friendlyResponseError("generation", 503, "GENERATION_UNAVAILABLE"), FRIENDLY.unavailable);
  assert.equal(friendlyResponseError("generation", 409, "RETRY_LIMIT_REACHED"), FRIENDLY.retryLimit);
  assert.equal(friendlyResponseError("generation", 500), FRIENDLY.busy);
  assert.equal(friendlyResponseError("generation", 503), FRIENDLY.unavailable);
});

test("image-to-pose responses map to photo-specific guidance", () => {
  assert.equal(friendlyResponseError("pose", 422), FRIENDLY.poseNoPerson);
  assert.equal(friendlyResponseError("pose", 413), FRIENDLY.poseUnreadable);
  assert.equal(friendlyResponseError("pose", 400), FRIENDLY.poseUnreadable);
  assert.equal(friendlyResponseError("pose", 429), FRIENDLY.poseHourly);
  assert.equal(friendlyResponseError("pose", 403), FRIENDLY.poseBusy);
  assert.equal(friendlyResponseError("pose", 502), FRIENDLY.poseBusy);
});

test("only FriendlyError text is shown; network and parse errors get the fallback", () => {
  assert.equal(friendlyMessage(new FriendlyError(FRIENDLY.poseTooLarge), FRIENDLY.poseBusy), FRIENDLY.poseTooLarge);
  assert.equal(friendlyMessage(new TypeError("Failed to fetch"), FRIENDLY.busy), FRIENDLY.busy);
  assert.equal(friendlyMessage(new SyntaxError("Unexpected token < in JSON"), FRIENDLY.busy), FRIENDLY.busy);
});
