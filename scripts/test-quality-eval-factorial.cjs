/* eslint-disable @typescript-eslint/no-require-imports */
// Sprint K: the effect of the analysis mode (PRE_ANALYSIS_MODE off|facing|full) kept apart from the
// effect of the two search switches (PRE_ANALYSIS_RAG, GENERATION_RAG). Every scene runs through the
// worker's runGeneration in all 12 combinations; outside requests are local stand-ins, so this
// measures what reaches the models, not what the models draw.
//   node --test scripts/test-quality-eval-factorial.cjs
//   QUALITY_EVAL_OUTPUT_DIR=artifacts/quality-eval node --test scripts/test-quality-eval-factorial.cjs   # writes runs.jsonl
const assert = require("node:assert/strict");
const { mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const H = require("./quality-eval-harness.cjs");

const models = H.jiti.import("@/lib/providers/models");

test("analysis mode and search switches change separate, additive parts of a generation", async (t) => {
  const M = await H.loadModules();
  const { IMAGE_MODEL_DEFAULT, ANALYSIS_MODEL_DEFAULT } = await models;
  const scenes = await H.loadScenes(M);
  const run = await H.createRunner(t, M);
  assert.equal(scenes.filter((scene) => scene.source === "captured").length, 7);
  assert.equal(scenes.filter((scene) => scene.source === "synthetic").length, 6);
  assert.equal(H.CONDITIONS.length, 12);

  const rows = [];
  for (const scene of scenes) {
    const corpus = H.matchingCorpus(scene);
    const R = {};
    for (const condition of H.CONDITIONS) {
      R[condition.id] = await run(scene, condition, { corpus });
      rows.push(R[condition.id]);
    }
    const at = (mode, a, g) => R[`${mode}|a${a}|g${g}`];
    const where = (text) => `${scene.id}: ${text}`;
    const base = at("off", 0, 0);

    // --- Every run: same pictures, size, quality, background and image model; one image call. ---
    for (const result of Object.values(R)) {
      const { mode, analysisRag, generationRag } = result.condition;
      const id = where(result.condition.id);
      assert.equal(result.model, IMAGE_MODEL_DEFAULT, id);
      assert.deepEqual([result.size, result.quality, result.background], [base.size, base.quality, base.background], id);
      assert.equal(result.calls.image, 1, id);
      assert.deepEqual(result.images, generationRag ? [...base.images, "composition.png"] : base.images, id);
      // The analysis call exists in full mode only, whatever the search switches say.
      assert.equal(result.calls.analysis ?? 0, mode === "full" ? 1 : 0, id);
      assert.equal(result.analysisModel, mode === "full" ? ANALYSIS_MODEL_DEFAULT : null, id);
      // Search requests: none when no usable path is on.
      const analysisPath = analysisRag && mode === "full";
      assert.equal(result.calls.embedding ?? 0, analysisPath || generationRag ? 1 : 0, id);
      assert.equal(result.calls.ownerSearch ?? 0, analysisPath ? 1 : 0, id);
      assert.equal(result.calls.sharedSearch ?? 0, analysisPath || generationRag ? 1 : 0, id);
      // One log line and one audit record whenever a switch is on, none otherwise.
      assert.equal(result.ragLines, analysisRag || generationRag ? 1 : 0, id);
      assert.equal("rag" in result.audit, analysisRag || generationRag, id);
      // The ledger rows of one run share one trace.
      assert.equal(new Set(result.events.map((event) => event.trace_id)).size, 1, id);
      assert.deepEqual(result.events.map((event) => event.operation).sort(),
        [...(analysisPath || generationRag ? ["rag_query_embedding"] : []), ...(mode === "full" ? ["scene_analysis"] : []), "image_generation"].sort(), id);
    }

    // --- Mode effect, search off: only the block after "Compose for" differs. ---
    const facingBlock = H.addedLines(base.prompt, at("facing", 0, 0).prompt);
    const analysisBlock = H.addedLines(base.prompt, at("full", 0, 0).prompt);
    assert.ok(facingBlock?.length >= 2, where("facing adds lines to the off prompt and removes none"));
    assert.match(facingBlock[0], /^BODY DIRECTION — /, where("facing block"));
    assert.ok(analysisBlock?.length >= 2, where("full adds lines to the off prompt and removes none"));
    assert.match(analysisBlock[0], /^SCENE ANALYSIS/, where("analysis block"));
    assert.doesNotMatch(at("full", 0, 0).prompt, /^BODY DIRECTION/m, where("a good analysis carries no separate facing block"));
    assert.deepEqual(
      [base.audit.preAnalysis.outcome, at("facing", 0, 0).audit.preAnalysis.outcome, at("full", 0, 0).audit.preAnalysis.outcome],
      ["disabled", "facing", "ok"], where("pre-analysis outcome per mode"));
    // The block states the rig's own directions: what the scene expects.
    const geometry = H.sceneGeometry(M, scene);
    scene.expect.figures.forEach((expected, i) => {
      assert.ok(geometry.figures[i].body.startsWith(expected.body), where(`figure ${i + 1} body ${geometry.figures[i].body} is ${expected.body}`));
      if (expected.head) assert.ok(geometry.figures[i].head.startsWith(expected.head), where(`figure ${i + 1} head`));
    });
    if (scene.expect.cameraAngle) assert.equal(geometry.cameraAngle, scene.expect.cameraAngle, where("camera angle"));
    assert.equal(facingBlock.length, 2 + geometry.figures.length, where("one facing line per figure plus header and camera"));

    // --- Analysis search effect: exists in full mode only, and only inside the analysis request. ---
    for (const mode of ["off", "facing"]) {
      const on = at(mode, 1, 0);
      assert.equal(on.prompt, at(mode, 0, 0).prompt, where(`${mode}: PRE_ANALYSIS_RAG leaves the prompt as it was`));
      assert.deepEqual([on.audit.rag.outcome, on.audit.rag.paths, on.audit.rag.analysisExamples], ["inactive", ["analysis"], 0], where(`${mode}: inactive`));
    }
    const fullOn = at("full", 1, 0);
    assert.match(fullOn.analysisText, /GEOMETRY EXAMPLES \(JSON\)/, where("examples reach the analysis request"));
    assert.ok(fullOn.analysisText.startsWith(at("full", 0, 0).analysisText), where("the examples are appended to the same request text"));
    assert.equal(fullOn.audit.rag.analysisExamples, 2, where("owner and shared example"));
    assert.equal(fullOn.events.find((event) => event.operation === "scene_analysis").input_meta.example_count, 2, where("ledger example count"));
    assert.equal(fullOn.prompt, at("full", 0, 0).prompt, where("same analysis answer, same image prompt: examples only act through the answer"));

    // --- Generation search effect: one picture and one line, the same line in every mode. ---
    const referenceLines = H.MODES.map((mode) => {
      const added = H.addedLines(at(mode, 0, 0).prompt, at(mode, 0, 1).prompt);
      assert.equal(added?.length, 1, where(`${mode}: GENERATION_RAG adds exactly one line`));
      assert.match(added[0], /^\[IMAGE \d+\] is a COMPOSITION REFERENCE\./, where(`${mode}: composition line`));
      assert.deepEqual([at(mode, 0, 1).audit.rag.referenceImage, at(mode, 0, 1).audit.rag.analysisExamples], [true, 0], where(`${mode}: reference only`));
      assert.equal(at(mode, 0, 1).events.find((event) => event.operation === "image_generation").input_meta.images.at(-1).role, "rag_reference", where(`${mode}: ledger role`));
      return added[0];
    });
    assert.equal(new Set(referenceLines).size, 1, where("the reference line does not depend on the analysis mode"));
    assert.equal(at("full", 0, 1).analysisText, at("full", 0, 0).analysisText, where("the reference picture does not reach the analysis request"));

    // --- Both switches: the two effects add up without touching each other. ---
    for (const mode of H.MODES) {
      assert.equal(at(mode, 1, 1).prompt, at(mode, 0, 1).prompt, where(`${mode}: both on equals generation-only for the image prompt`));
      assert.deepEqual(at(mode, 1, 1).audit.rag.paths, ["analysis", "generation"], where(`${mode}: both paths recorded`));
      assert.equal(at(mode, 1, 1).audit.rag.analysis.outcome, mode === "full" ? "adopted" : "inactive", where(`${mode}: analysis path`));
      assert.equal(at(mode, 1, 1).audit.rag.generation.outcome, "adopted", where(`${mode}: generation path`));
    }
    assert.equal(at("full", 1, 1).analysisText, fullOn.analysisText, where("both on equals analysis-only for the analysis request"));

    // --- What result feedback stores (0021): the search variables, but not the analysis mode. ---
    const record = (mode, a, g) => at(mode, a, g).feedbackRecord;
    for (const mode of H.MODES) {
      assert.deepEqual(record(mode, 0, 0), { p_enabled: false, p_outcome: "off", p_analysis_examples: 0, p_reference_image: false }, where(`${mode}: off record`));
      assert.deepEqual(record(mode, 0, 1), { p_enabled: true, p_outcome: "adopted", p_analysis_examples: 0, p_reference_image: true }, where(`${mode}: reference record`));
      assert.deepEqual(record(mode, 1, 0), mode === "full"
        ? { p_enabled: true, p_outcome: "adopted", p_analysis_examples: 2, p_reference_image: false }
        : { p_enabled: true, p_outcome: "inactive", p_analysis_examples: 0, p_reference_image: false }, where(`${mode}: analysis record`));
      assert.deepEqual(record(mode, 1, 1), { p_enabled: true, p_outcome: "adopted", p_analysis_examples: mode === "full" ? 2 : 0, p_reference_image: true }, where(`${mode}: both record`));
    }
  }

  assert.equal(rows.length, 13 * 12);
  const output = process.env.QUALITY_EVAL_OUTPUT_DIR;
  if (output) {
    mkdirSync(output, { recursive: true });
    writeFileSync(path.join(output, "runs.jsonl"), rows.map((row) => JSON.stringify({
      sceneId: row.sceneId, ...row.condition, mocked: true, models: { image: row.model, analysis: row.analysisModel },
      promptSha256: row.promptSha256, promptChars: row.prompt.length, analysisTextChars: row.analysisText?.length ?? null,
      images: row.images, size: row.size, quality: row.quality, background: row.background, calls: row.calls,
      preAnalysis: row.audit.preAnalysis.outcome, rag: row.audit.rag ? { outcome: row.audit.rag.outcome, analysisExamples: row.audit.rag.analysisExamples, referenceImage: row.audit.rag.referenceImage } : null,
      feedbackRecord: row.feedbackRecord, localWallMs: row.wallMs,
    })).join("\n") + "\n");
  }
});

test("a failed analysis with adopted examples: the facing block is used and the examples are not credited", async (t) => {
  const M = await H.loadModules();
  const scenes = await H.loadScenes(M);
  const run = await H.createRunner(t, M);
  const full = { mode: "full", analysisRag: true, generationRag: false };
  const failures = [
    ["not JSON", "this is not JSON"],
    ["schema", { version: 1 }],
    ["figure mapping", (scene) => ({ ...scene.analysisRaw, figures: scene.analysisRaw.figures.map((figure) => ({ ...figure, figure: figure.figure + 1 })) })],
  ];
  for (const scene of scenes) {
    const facing = await run(scene, { mode: "facing", analysisRag: false, generationRag: false });
    for (const [reason, answer] of failures) {
      const result = await run(scene, full, { corpus: H.matchingCorpus(scene), analysisAnswer: typeof answer === "function" ? answer(scene) : answer });
      const id = `${scene.id}: ${reason}`;
      assert.equal(result.audit.preAnalysis.outcome, "invalid", id);
      assert.match(result.audit.preAnalysis.reason, new RegExp(`^${reason}`), id);
      assert.equal(result.prompt, facing.prompt, `${id}: the prompt is the facing-mode prompt`);
      assert.equal(result.audit.rag.analysisExamples, 2, `${id}: the examples were sent`);
      assert.deepEqual(result.feedbackRecord, { p_enabled: true, p_outcome: "adopted", p_analysis_examples: 0, p_reference_image: false }, `${id}: not credited to the result`);
      assert.equal(result.calls.image, 1, `${id}: the image is still generated once`);
    }
  }
});

test("an analysis that contradicts the rig is corrected, so a wrong answer cannot turn a figure around", async (t) => {
  const M = await H.loadModules();
  const scenes = await H.loadScenes(M);
  const run = await H.createRunner(t, M);
  const flip = { front: "back", back: "front" };
  let checked = 0;
  for (const scene of scenes) {
    const geometry = H.sceneGeometry(M, scene);
    if (!geometry.figures.some((figure) => flip[figure.body])) continue;
    const wrong = {
      ...scene.analysisRaw,
      figures: scene.analysisRaw.figures.map((figure, i) => ({ ...figure, bodyFacing: flip[geometry.figures[i].body] ?? figure.bodyFacing })),
    };
    const off = { mode: "full", analysisRag: false, generationRag: false };
    const good = await run(scene, off, { analysisAnswer: { ...scene.analysisRaw, figures: scene.analysisRaw.figures.map((figure, i) => ({ ...figure, bodyFacing: geometry.figures[i].body })) } });
    const corrected = await run(scene, off, { analysisAnswer: wrong });
    assert.equal(corrected.audit.preAnalysis.outcome, "ok", scene.id);
    assert.ok(corrected.audit.preAnalysis.overrides.some((line) => /front\/back conflict/.test(line)), `${scene.id}: the override is recorded`);
    assert.equal(corrected.prompt, good.prompt, `${scene.id}: the prompt states the rig's direction`);
    checked += 1;
  }
  assert.ok(checked >= 8, `${checked} scenes with a front or back figure`);
});
