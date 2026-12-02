/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const esbuild = require("esbuild");
const Module = require("module");
const compiled = esbuild.buildSync({ entryPoints: ["lib/generation/image-format.ts"], bundle: true, platform: "node", format: "cjs", write: false });
const mod = new Module(process.cwd() + "/image-format-test.cjs");
mod.filename = process.cwd() + "/image-format-test.cjs";
mod._compile(compiled.outputFiles[0].text, mod.filename);
const { imageExtension } = mod.exports;

test("output path suffix follows actual MIME instead of provider", () => {
  assert.equal(imageExtension("image/png"), "png");
  assert.equal(imageExtension("image/jpeg"), "jpg");
  assert.equal(imageExtension("image/webp; charset=binary"), "webp");
  assert.equal(imageExtension("image/svg+xml"), null);
});
