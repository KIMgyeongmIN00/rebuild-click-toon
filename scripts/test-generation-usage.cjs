/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const esbuild = require("esbuild");
const Module = require("module");
const result = esbuild.buildSync({ entryPoints: ["lib/generation/usage.ts"], bundle: true, platform: "node", format: "cjs", write: false });
const compiled = new Module(process.cwd() + "/usage-test.cjs");
compiled.filename = process.cwd() + "/usage-test.cjs";
compiled._compile(result.outputFiles[0].text, compiled.filename);
const { openAIUsage, geminiUsage } = compiled.exports;

test("missing usage remains unknown rather than free", () => {
  assert.equal(openAIUsage(undefined), null);
  assert.equal(geminiUsage(undefined), null);
  assert.equal(geminiUsage({ totalTokenCount: 10 }).outputImageTokens, null);
});

test("provider counts are normalized without guessing unreported modalities", () => {
  assert.deepEqual(openAIUsage({ input_tokens_details: { text_tokens: 14, image_tokens: 0 }, output_tokens: 196, total_tokens: 210 }), {
    inputTextTokens: 14, inputImageTokens: 0, outputTextTokens: null, outputImageTokens: 196, totalTokens: 210,
  });
  assert.deepEqual(geminiUsage({ promptTokensDetails: [{ modality: "TEXT", tokenCount: 9 }], candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 1120 }], totalTokenCount: 1425 }), {
    inputTextTokens: 9, inputImageTokens: null, outputTextTokens: null, outputImageTokens: 1120, totalTokens: 1425,
  });
});

test("invalid and multiple counts are handled conservatively", () => {
  assert.equal(openAIUsage({ output_tokens: -1 }).outputImageTokens, null);
  assert.equal(geminiUsage({ candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 4 }, { modality: "IMAGE", tokenCount: 6 }] }).outputImageTokens, 10);
});
