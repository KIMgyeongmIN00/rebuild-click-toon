/* eslint-disable @typescript-eslint/no-require-imports */
// Source maps hold the original code: they go to Sentry and never to the public files.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { check, main, settings, strip, upload } = require("./sentry-sourcemaps.cjs");

const TOKEN = "synthetic-token";
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ct-maps-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const chunks = path.join(root, ".open-next/assets/_next/static/chunks");
  fs.mkdirSync(chunks, { recursive: true });
  fs.writeFileSync(path.join(chunks, "a.js"), "run();\n//# debugId=1\n//# sourceMappingURL=a.js.map");
  fs.writeFileSync(path.join(chunks, "a.js.map"), "{}");
  fs.writeFileSync(path.join(chunks, "a.css"), "b{}\n/*# sourceMappingURL=a.css.map*/");
  fs.writeFileSync(path.join(chunks, "a.css.map"), "{}");
  return { root, assets: path.join(root, ".open-next/assets"), chunks };
}

test("maps and their links are removed; the code and its debug id stay", (t) => {
  const { assets, chunks } = fixture(t);
  assert.throws(() => check(assets), /2 source maps would be public/);
  assert.equal(strip(assets), 2);
  assert.doesNotThrow(() => check(assets));
  assert.equal(fs.readFileSync(path.join(chunks, "a.js"), "utf8"), "run();\n//# debugId=1\n");
  assert.equal(fs.readFileSync(path.join(chunks, "a.css"), "utf8"), "b{}\n");
});

test("without a token the build goes on with the maps removed; a failed upload fails it, also removed", (t) => {
  t.mock.method(console, "warn", () => {}); t.mock.method(console, "log", () => {});
  const first = fixture(t);
  const saved = { ...process.env };
  for (const name of ["SENTRY_AUTH_TOKEN", "SENTRY_ORG", "SENTRY_PROJECT"]) delete process.env[name];
  try {
    main(first.root);
    assert.doesNotThrow(() => check(first.assets));
    const second = fixture(t); // no CLI in this folder, so the upload cannot run
    fs.writeFileSync(path.join(second.root, ".env.sentry-build-plugin"), `SENTRY_AUTH_TOKEN=${TOKEN}\nSENTRY_ORG=o\nSENTRY_PROJECT=p\n`);
    assert.throws(() => main(second.root), /upload failed/);
    assert.doesNotThrow(() => check(second.assets));
  } finally { process.env = saved; }
});

test("the token is passed by environment and never shown", () => {
  assert.equal(settings("/nonexistent", { SENTRY_AUTH_TOKEN: TOKEN, SENTRY_ORG: "o" }), null);
  const values = settings("/nonexistent", { SENTRY_AUTH_TOKEN: TOKEN, SENTRY_ORG: "o", SENTRY_PROJECT: "p" });
  let call;
  assert.throws(() => upload("/r", "/r/assets", values, (...args) => { call = args; return { status: 1, stderr: `bad ${TOKEN}` }; }),
    (error) => !error.message.includes(TOKEN) && /\[token\]/.test(error.message));
  assert.ok(!call[1].join(" ").includes(TOKEN));
  assert.ok(!call[1].includes("--no-rewrite"), "it would upload maps without their debug ids");
  assert.equal(call[2].env.SENTRY_AUTH_TOKEN, TOKEN);
});

test("the build strips maps and the deploy refuses them", () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(__dirname, "../package.json"), "utf8"));
  assert.match(scripts["cf:build"], /sentry-sourcemaps\.cjs$/);
  assert.match(scripts["cf:deploy"], /sentry-sourcemaps\.cjs check && opennextjs-cloudflare deploy$/);
});
