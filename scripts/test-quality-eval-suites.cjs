/* eslint-disable @typescript-eslint/no-require-imports */
// Sprint K: the evaluation table (scripts/fixtures/quality-eval/suites.json) checked against the
// code and the recorded evidence, so the baseline model and the evaluated version cannot drift
// apart unnoticed.
//   node --test scripts/test-quality-eval-suites.cjs
const assert = require("node:assert/strict");
const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const H = require("./quality-eval-harness.cjs");

const table = H.readJson(path.join(H.FIXTURE_DIR, "suites.json"));
const matrix = H.readJson(H.fromRepo("docs/rebuild/ai-test-results/quality-matrix.json"));
const AREAS = ["generation", "search", "photo_pose", "duo", "style", "feedback"];
const NEEDS = ["paid", "real_photo", "db", "human", "device"];

test("the table splits the checks into six areas, each with offline tests and named unverified cases", () => {
  assert.equal(table.version, 1);
  assert.deepEqual(table.suites.map((suite) => suite.id), AREAS);
  const unverified = table.suites.flatMap((suite) => suite.unverified);
  assert.equal(new Set(unverified.map((item) => item.id)).size, unverified.length, "unverified ids are unique");
  for (const suite of table.suites) {
    assert.ok(suite.offline.length >= 2 && suite.criteria.length >= 2 && suite.unverified.length >= 2, suite.id);
    for (const variable of suite.variables) assert.ok(table.variables[variable], `${suite.id}: ${variable}`);
    for (const item of suite.offline) assert.ok(existsSync(H.fromRepo(item.test)), `${suite.id}: ${item.test} exists`);
    for (const item of suite.unverified) {
      assert.ok(NEEDS.includes(item.needs), `${item.id}: ${item.needs}`);
      assert.ok(item.what.length > 10, item.id);
    }
    // Every area has at least one check added in this sprint and at least one that was there before.
    assert.ok(suite.offline.some((item) => item.test.includes("test-quality-eval-")), `${suite.id}: sprint K check`);
    assert.ok(suite.offline.some((item) => !item.test.includes("test-quality-eval-")), `${suite.id}: earlier check`);
  }
  // What needs money, real photos, a database, a person or a device is never listed as an offline check.
  assert.ok(unverified.filter((item) => item.needs === "paid").length >= 8);
  assert.ok(unverified.some((item) => item.needs === "real_photo"));
  // The human scoring matrix stays as it is and every case of it belongs to an area.
  const mapped = table.suites.flatMap((suite) => suite.matrixCases ?? []);
  assert.deepEqual(mapped.toSorted(), matrix.cases.map((item) => item.id).toSorted());
});

test("the evaluated version is the code's: models, versions, thresholds and the production switches", async () => {
  const [models, analysis, summary, cost, matches, poseSearch] = await Promise.all([
    H.jiti.import("@/lib/providers/models"), H.jiti.import("@/lib/providers/scene-analysis"), H.jiti.import("@/lib/rag/pose-example-summary"),
    H.jiti.import("@/lib/generation/estimated-cost"), H.jiti.import("@/lib/rag/matches"), H.jiti.import("@/lib/rag/pose-example-search"),
  ]);
  const { evaluated, production } = table.baseline;
  const strip = (value) => Object.fromEntries(Object.entries(value).filter(([key]) => key !== "note"));
  assert.deepEqual(strip(evaluated), {
    imageModel: models.IMAGE_MODEL_DEFAULT,
    analysisModel: models.ANALYSIS_MODEL_DEFAULT,
    embeddingModel: models.EMBEDDING_MODEL_DEFAULT,
    sceneAnalysisVersion: analysis.SCENE_ANALYSIS_VERSION,
    poseSummaryVersion: summary.POSE_SUMMARY_VERSION,
    rateVersion: cost.RATE_VERSION,
    visualSearch: {
      analysisThreshold: matches.ANALYSIS_RAG_THRESHOLD, analysisExamples: matches.ANALYSIS_RAG_K,
      generationThreshold: matches.GENERATION_RAG_THRESHOLD, generationCandidates: matches.GENERATION_RAG_CANDIDATES,
    },
    photoPoseSearch: {
      minSimilarity: poseSearch.POSE_RAG_MIN_SIMILARITY, minAgreement: poseSearch.POSE_RAG_MIN_AGREEMENT,
      minKnownWords: poseSearch.POSE_RAG_MIN_KNOWN, perPerson: poseSearch.POSE_RAG_PER_PERSON,
      maxExamples: poseSearch.POSE_RAG_MAX_EXAMPLES, candidates: poseSearch.POSE_RAG_CANDIDATES,
    },
  }, "a changed model, version or threshold needs a new measurement and a new table entry");
  // Both evaluated models have a rate, so a recorded run can be priced.
  for (const model of [evaluated.imageModel, evaluated.analysisModel]) {
    assert.notEqual(cost.estimateKnownCostUsd(model, { inputTokens: 1000, outputTokens: 1000, totalTokens: 2000 }), null, model);
  }
  // wrangler.jsonc is what a deploy applies; this does not read the running Worker.
  const vars = JSON.parse(readFileSync(H.fromRepo("wrangler.jsonc"), "utf8").match(/"vars":\s*(\{[^\n]*\})/)[1]);
  const switches = strip(production);
  assert.deepEqual(Object.fromEntries(Object.keys(switches).map((key) => [key, vars[key]])), switches);
  assert.deepEqual(Object.keys(vars).filter((key) => /^OPENAI_.*MODEL$/.test(key)), [], "no model override: the defaults are what runs");
  for (const [name, variable] of Object.entries(table.variables)) assert.ok(variable.env in switches, `${name}: ${variable.env}`);
});

test("the recorded paid run is reproduced from its files, and it is not the evaluated image model", async () => {
  const { IMAGE_MODEL_DEFAULT } = await H.jiti.import("@/lib/providers/models");
  const recorded = table.baseline.recordedEvidence;
  const dir = H.fromRepo(recorded.path);
  const runs = readFileSync(path.join(dir, "runs.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.equal(runs.length, recorded.runs);
  assert.deepEqual([...new Set(runs.map((run) => run.gitSha.slice(0, 7)))], [recorded.gitSha]);
  assert.deepEqual([...new Set(runs.map((run) => run.models.image))], [recorded.imageModel]);
  assert.deepEqual([...new Set(runs.filter((run) => run.mode === "full").map((run) => run.models.analysis))], [recorded.analysisModel]);
  assert.equal(new Set(runs.map((run) => run.caseId)).size, recorded.scenes);
  assert.equal(recorded.sameImageModelAsEvaluated, recorded.imageModel === IMAGE_MODEL_DEFAULT,
    "when the evidence is recorded again with the current model, update this flag and the numbers");
  assert.equal(recorded.sameImageModelAsEvaluated, false, "today there is no scored baseline for the current image model");

  const rows = readFileSync(path.join(dir, recorded.scoring), "utf8").trim().split("\n").map((line) => line.split(","));
  const header = rows.shift();
  const column = (name) => header.indexOf(name);
  const scored = ["facing_correct", "head_correct", "pose_match", "crop_match", "figure_count_ok", "identity_ok", "style_ok"];
  for (const mode of H.MODES) {
    const ofMode = rows.filter((row) => row[column("mode")] === mode);
    const perRun = runs.filter((run) => run.mode === mode);
    assert.equal(ofMode.length, recorded.scenes, mode);
    assert.equal(perRun.length, recorded.scenes * recorded.samplesPerSceneAndMode, mode);
    const ratio = (name) => `${ofMode.filter((row) => row[column(name)] === "1").length}/${ofMode.length}`;
    const allOk = `${ofMode.filter((row) => scored.every((name) => row[column(name)] === "1")).length}/${ofMode.length}`;
    assert.deepEqual({ facing_correct: ratio("facing_correct"), head_correct: ratio("head_correct"), all_ok: allOk }, recorded.accuracy[mode], mode);
    const wall = perRun.map((run) => run.totalWallMs).toSorted((a, b) => a - b);
    assert.deepEqual({ n: wall.length, mean: Math.round(wall.reduce((a, b) => a + b, 0) / wall.length), p50: wall[3], max: wall.at(-1) }, recorded.latencyMs[mode], mode);
    const cost = perRun.reduce((sum, run) => sum + run.cost.totalOfficialUsd, 0) / perRun.length;
    assert.equal(Number(cost.toFixed(4)), recorded.costUsdMean[mode], mode);
    // No retrieval took part in the recorded run: its numbers are about the analysis mode only.
    assert.ok(perRun.every((run) => !("rag" in run)), mode);
  }
  // The human scoring sheet is still empty.
  const human = readFileSync(path.join(dir, "scoring.csv"), "utf8").trim().split("\n").slice(1);
  assert.ok(human.every((line) => /^[a-z_0-9]+,[a-z]+,+$/.test(line)), "scoring.csv has no human scores yet");
});

test("the admin feedback summary groups by retrieval use only: which conditions it merges", async (t) => {
  const M = await H.loadModules();
  const scenes = await H.loadScenes(M);
  const run = await H.createRunner(t, M);
  const scene = scenes.find((item) => item.id === "duo_front_back");
  // The grouping of bootstrap/0021, restated here; the two expressions are checked against the SQL below.
  const sql = readFileSync(H.fromRepo("supabase/bootstrap/0021_result_feedback.sql"), "utf8");
  assert.match(sql, /coalesce\(p_enabled, false\), v_examples > 0 or v_reference,/);
  assert.match(sql, /case when f\.rag_used then 'used' when f\.rag_used is null then 'unknown'\s+when f\.rag_enabled is false then 'off' else 'not_used' end as rag_group/);
  const group = (record) => record.p_analysis_examples > 0 || record.p_reference_image ? "used" : record.p_enabled === false ? "off" : "not_used";
  const groups = {};
  for (const condition of H.CONDITIONS) {
    const result = await run(scene, condition, { corpus: H.matchingCorpus(scene) });
    (groups[group(result.feedbackRecord)] ??= []).push(condition.id);
  }
  assert.deepEqual(groups, {
    off: ["off|a0|g0", "facing|a0|g0", "full|a0|g0"],
    // Reference only, examples only and both are one group; the stored columns can still split them.
    used: ["off|a0|g1", "off|a1|g1", "facing|a0|g1", "facing|a1|g1", "full|a0|g1", "full|a1|g0", "full|a1|g1"],
    // A switch that was on but could not act in this mode.
    not_used: ["off|a1|g0", "facing|a1|g0"],
  });
});
