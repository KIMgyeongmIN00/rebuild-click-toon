/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const esbuild = require("esbuild");
const Module = require("module");
const result = esbuild.buildSync({ entryPoints: ["lib/generation/estimated-cost.ts"], bundle: true, platform: "node", format: "cjs", write: false });
const mod = new Module(process.cwd() + "/cost-test.cjs");
mod.filename = process.cwd() + "/cost-test.cjs";
mod._compile(result.outputFiles[0].text, mod.filename);
const { estimateKnownCostUsd, RATE_VERSION } = mod.exports;
const usage = { inputTextTokens: 14, inputImageTokens: 0, outputTextTokens: null, outputImageTokens: 196, totalTokens: 210 };

test("sunburst has a standard-rate entry", () => {
  const u = { inputTextTokens: 833, inputImageTokens: 2240, outputTextTokens: null, outputImageTokens: 1294, totalTokens: 4367 };
  assert.ok(Math.abs(estimateKnownCostUsd("gpt-image-2.6-sunburst", u) - (833 * 5 + 2240 * 8 + 1294 * 30) / 1e6) < 1e-10);
});

test("gpt-image-2 uses standard text input, image input and image output rates", () => {
  const u = { inputTextTokens: 1000, inputImageTokens: 1000, outputTextTokens: null, outputImageTokens: 1000, totalTokens: 3000 };
  assert.equal(estimateKnownCostUsd("gpt-image-2", u), (5 + 8 + 30) / 1000);
  assert.equal(RATE_VERSION, "public-standard-2026-12-07");
});

test("gpt-6.1-terra uses standard analysis input and output rates", () => {
  const u = { inputTextTokens: 400, inputImageTokens: 1600, outputTextTokens: 200, outputImageTokens: null, totalTokens: 2200 };
  assert.equal(estimateKnownCostUsd("gpt-6.1-terra", u), (2000 + 200 * 5) / 1e6);
});

test("calculates the known portion and does not invent usage for unknown models", () => {
  assert.ok(Math.abs(estimateKnownCostUsd("gpt-image-2", usage) - 0.00595) < 1e-10);
  assert.equal(estimateKnownCostUsd("unknown", usage), null);
  assert.equal(estimateKnownCostUsd("gpt-image-2", null), null);
});
