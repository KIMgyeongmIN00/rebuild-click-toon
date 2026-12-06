/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const esbuild = require("esbuild");
const Module = require("module");
const result = esbuild.buildSync({ entryPoints: ["lib/generation/estimated-cost.ts"], bundle: true, platform: "node", format: "cjs", write: false });
const mod = new Module(process.cwd() + "/cost-test.cjs");
mod.filename = process.cwd() + "/cost-test.cjs";
mod._compile(result.outputFiles[0].text, mod.filename);
const { estimateKnownCostUsd } = mod.exports;
const usage = { inputTextTokens: 14, inputImageTokens: 0, outputTextTokens: null, outputImageTokens: 196, totalTokens: 210 };

test("sunburst has a standard-rate entry", () => {
  const u = { inputTextTokens: 833, inputImageTokens: 2240, outputTextTokens: null, outputImageTokens: 1294, totalTokens: 4367 };
  assert.ok(Math.abs(estimateKnownCostUsd("gpt-image-2.6-sunburst", u) - (833 * 5 + 2240 * 8 + 1294 * 30) / 1e6) < 1e-10);
});

test("calculates the known portion and does not invent usage for unknown models", () => {
  assert.ok(Math.abs(estimateKnownCostUsd("gpt-image-2", usage) - 0.002975) < 1e-10);
  assert.equal(estimateKnownCostUsd("unknown", usage), null);
  assert.equal(estimateKnownCostUsd("gpt-image-2", null), null);
});
