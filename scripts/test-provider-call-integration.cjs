/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);
const requests = [];
const tracked = [];
let nextImageError;
class FakeOpenAI {
  constructor(options) {
    this.images = { edit: async (body) => {
      requests.push({ options, body });
      if (nextImageError) {
        const error = nextImageError;
        nextImageError = undefined;
        throw error;
      }
      return { _request_id: "req_image", data: [{ b64_json: "cG5n" }] };
    } };
    this.responses = { create: async (body) => {
      requests.push({ options, body });
      return { _request_id: "req_analysis", output_text: "{}" };
    } };
  }
}
const oldLoad = Module._load;
Module._load = function (name, ...args) {
  if (name === "openai") return { __esModule: true, default: FakeOpenAI, toFile: async (_bytes, filename) => filename };
  if (name === "@/lib/server/ai-call-tracking") return { trackOpenAICall: async (metadata, call) => {
    const attempt = { metadata };
    tracked.push(attempt);
    attempt.response = await call();
    return attempt.response;
  } };
  const resolved = name.startsWith("@/") ? path.resolve(__dirname, "..", name.slice(2)) : name;
  return oldLoad.call(this, resolved, ...args);
};

const { openaiAdapter } = require("../lib/providers/openai.ts");
const { openAIAnalysisCall, runPreAnalysis } = require("../lib/generation/pre-analysis.ts");
const { DEFAULT_POSE } = require("../types/pose.ts");
const img = (length) => ({ buffer: Buffer.alloc(length), mime: "image/png" });
const meta = { mainConcept: "hero", proportions: {}, tags: [] };
const size = { w: 864, h: 1152, aspect: "3:4" };
const writeEvent = async () => {};

test("records ordered image inputs and the actual API parameters for generation", async () => {
  await openaiAdapter.generate({
    apiKey: "fake",
    generationId: "job",
    characters: [{ name: "Hero", meta, image: img(3) }],
    figures: [],
    pose: { ...DEFAULT_POSE, background: "transparent" },
    poseRenderImage: img(7),
    styleImage: img(9),
    compositionImage: img(15),
    size,
  });
  const { metadata, response } = tracked.at(-1);
  const { options, body } = requests.at(-1);
  assert.equal(options.maxRetries, 0);
  assert.equal(metadata.operation, "image_generation");
  assert.equal(metadata.generationId, "job");
  assert.deepEqual(metadata.input, {
    texts: [body.prompt],
    images: [
      { role: "character_reference", bytes: 3 },
      { role: "pose_render", bytes: 7 },
      { role: "style_reference", bytes: 9 },
      { role: "rag_reference", bytes: 15 },
    ],
    width: 864,
    height: 1152,
    quality: "high",
    background: "transparent",
  });
  assert.deepEqual(body.image, ["ref1.png", "pose.png", "style.png", "composition.png"]);
  assert.equal(response._request_id, "req_image");
});

test("tracks a concept experiment with an explicit writer and actual output dimensions", async () => {
  await openaiAdapter.generateConcept({
    apiKey: "fake", traceId: "experiment", writeEvent, characterName: "Hero", characterMeta: meta,
    referenceImage: img(3), size,
  });
  const { metadata } = tracked.at(-1);
  const { options, body } = requests.at(-1);
  assert.equal(options.maxRetries, 0);
  assert.equal(metadata.operation, "concept_generation");
  assert.equal(metadata.traceId, "experiment");
  assert.equal(metadata.writeEvent, writeEvent);
  assert.equal(body.size, "1024x1536");
  assert.deepEqual([metadata.input.width, metadata.input.height], [1024, 1536]);
  assert.deepEqual(metadata.input.images, [{ role: "character_reference", bytes: 3 }]);
});

test("records each app-level retry as a separate provider attempt", async (context) => {
  context.mock.method(globalThis, "setTimeout", (callback) => queueMicrotask(callback));
  context.mock.method(console, "warn", () => {});
  nextImageError = Object.assign(new Error("rate limit"), { status: 429 });
  const before = tracked.length;
  await openaiAdapter.generateConcept({
    apiKey: "fake", generationId: "retried-job", characterName: "Hero", characterMeta: meta,
    referenceImage: img(3), size,
  });
  const attempts = tracked.slice(before);
  assert.equal(attempts.length, 2);
  assert.ok(attempts.every(({ metadata }) => metadata.generationId === "retried-job"));
  assert.equal(attempts[0].response, undefined);
  assert.equal(attempts[1].response._request_id, "req_image");
});

test("tracks the exact analysis input and only issues the full-mode call", async () => {
  const original = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "fake";
  try {
    const signal = new AbortController().signal;
    await openAIAnalysisCall({
      model: "test-model", instructions: "system", text: "scene with examples", image: img(7), signal,
      traceId: "analysis-experiment", writeEvent, exampleCount: 2,
    });
    const { metadata, response } = tracked.at(-1);
    const { options, body } = requests.at(-1);
    assert.equal(options.maxRetries, 0);
    assert.equal(metadata.operation, "scene_analysis");
    assert.equal(metadata.traceId, "analysis-experiment");
    assert.equal(metadata.writeEvent, writeEvent);
    assert.equal(metadata.model, body.model);
    assert.deepEqual(metadata.input, {
      texts: [body.instructions, body.input[0].content[0].text],
      images: [{ role: "pose_render", bytes: 7 }],
      exampleCount: 2,
    });
    assert.equal(response._request_id, "req_analysis");

    const pose = { pose: DEFAULT_POSE, figures: [], characterNames: [], poseRenderImage: img(7) };
    const previousCount = tracked.length;
    await runPreAnalysis(pose, { mode: "facing", generationId: "job" });
    await runPreAnalysis(pose, { mode: "off", generationId: "job" });
    assert.equal(tracked.length, previousCount);
    await runPreAnalysis(pose, { mode: "full", generationId: "job" });
    assert.equal(tracked.at(-1).metadata.generationId, "job");
  } finally {
    if (original === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = original;
  }
});
