/* eslint-disable @typescript-eslint/no-require-imports */
// Sprint K: offline measurement of the photo-pose example search after the vector search, the part
// that is deterministic (same stance, word agreement >= 0.7, two per person). The corpus is the 52
// reviewed seeds, every row at the same similarity, so the embedding model plays no part: these
// numbers say what the word filter can and cannot tell apart, not how well a photo is read.
//   node --test scripts/test-quality-eval-photo-pose.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const H = require("./quality-eval-harness.cjs");

const TIED_SIMILARITY = 0.9;
const load = async () => {
  const [seeds, summary, search] = await Promise.all([
    H.jiti.import("@/lib/pose/pose-example-seeds"), H.jiti.import("@/lib/rag/pose-example-summary"), H.jiti.import("@/lib/rag/pose-example-search"),
  ]);
  const rows = seeds.POSE_EXAMPLE_SEEDS.map((seed, i) => ({
    example_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, source_kind: "seed", seed_key: seed.key,
    corpus: "shared", similarity: TIED_SIMILARITY, pose_json: seed.pose,
  }));
  return { seeds: seeds.POSE_EXAMPLE_SEEDS, summary, search, rows };
};

/** What an observer that confuses the subject's left and right would report. */
const swapTurn = (turn) => turn === "toward its left" ? "toward its right" : turn === "toward its right" ? "toward its left" : turn;
const mirrored = (traits) => ({
  ...traits, torsoTurn: swapTurn(traits.torsoTurn), headTurn: swapTurn(traits.headTurn),
  leftArm: traits.rightArm, rightArm: traits.leftArm, leftLeg: traits.rightLeg, rightLeg: traits.leftLeg,
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const topTwo = (selected) => selected.slice(0, 2).map((row) => row.seedKey);

test("measured baseline of the word filter over the 52 seeds (tied similarity)", async () => {
  const { seeds, summary, search, rows } = await load();
  const metrics = {
    seeds: seeds.length, distinctWordSets: new Set(), selfAtFullAgreement: 0, selfInTopTwo: 0,
    asymmetric: 0, mirroredQueryAdoptsAny: 0, mirroredQueryAdoptsOriginal: [],
    waistUpSearched: 0, waistUpAdoptsAny: 0, waistUpSelfInTopTwo: 0,
  };
  for (const seed of seeds) {
    const traits = summary.poseTraits(seed.pose);
    metrics.distinctWordSets.add(JSON.stringify(traits));
    const selected = search.selectPoseExamples(traits, rows);
    // Every adopted row shares the query's stance and enough words: the filter's own contract.
    for (const row of selected) {
      assert.equal(row.traits.stance, traits.stance, seed.key);
      assert.ok(row.agreement >= search.POSE_RAG_MIN_AGREEMENT, seed.key);
    }
    if (selected.some((row) => row.seedKey === seed.key && row.agreement === 1)) metrics.selfAtFullAgreement += 1;
    if (topTwo(selected).includes(seed.key)) metrics.selfInTopTwo += 1;

    const flipped = mirrored(traits);
    if (!same(flipped, traits)) {
      metrics.asymmetric += 1;
      const afterFlip = search.selectPoseExamples(flipped, rows);
      if (afterFlip.length) metrics.mirroredQueryAdoptsAny += 1;
      if (topTwo(afterFlip).includes(seed.key)) metrics.mirroredQueryAdoptsOriginal.push(seed.key);
    }

    // A waist-up photo: the stance and both legs are not visible.
    const waistUp = { ...traits, stance: null, leftLeg: { thigh: null, knee: null }, rightLeg: { thigh: null, knee: null } };
    if (summary.knownTraitCount(waistUp) >= search.POSE_RAG_MIN_KNOWN) metrics.waistUpSearched += 1;
    const cropped = search.selectPoseExamples(waistUp, rows);
    if (cropped.length) metrics.waistUpAdoptsAny += 1;
    if (topTwo(cropped).includes(seed.key)) metrics.waistUpSelfInTopTwo += 1;
  }
  // Measured 2026-12-18 on sprint/quality (base 7479703). A different number means the vocabulary,
  // the thresholds or the seeds changed: measure again and update docs/rebuild/common/sprint-K.md.
  assert.deepEqual({ ...metrics, distinctWordSets: metrics.distinctWordSets.size }, {
    seeds: 52,
    distinctWordSets: 47,
    selfAtFullAgreement: 52,
    selfInTopTwo: 49,
    asymmetric: 25,
    mirroredQueryAdoptsAny: 12,
    mirroredQueryAdoptsOriginal: ["preset:guard", "preset:selfie", "authored:side_lunge", "authored:chin_on_hand"],
    waistUpSearched: 52,
    waistUpAdoptsAny: 52,
    waistUpSelfInTopTwo: 46,
  });
  assert.deepEqual([search.POSE_RAG_MIN_SIMILARITY, search.POSE_RAG_MIN_AGREEMENT, search.POSE_RAG_MIN_KNOWN, search.POSE_RAG_PER_PERSON, search.POSE_RAG_MAX_EXAMPLES],
    [0.5, 0.7, 5, 2, 4], "the thresholds these numbers were measured with");
});

test("hand-written observations: intended seeds are adopted, impossible or unreadable poses keep the fixed examples", async (t) => {
  const { summary, search, rows } = await load();
  const fixture = H.readJson(path.join(H.FIXTURE_DIR, "photo-pose-observations.json"));
  t.mock.method(console, "info", () => {});
  let embeddings = 0;
  const deps = {
    sb: { rpc: () => ({ abortSignal: async () => ({ data: rows, error: null }) }) },
    embed: async () => { embeddings += 1; return { vector: [1] }; },
  };
  const tally = { cases: fixture.cases.length, adopted: 0, fallback: 0, knownLimit: 0 };
  assert.equal(new Set(fixture.cases.map((item) => item.id)).size, fixture.cases.length);
  for (const item of fixture.cases) {
    const traits = summary.traitsFromPoseKey(item.poseKey);
    const before = embeddings;
    const { text, summary: record } = await search.retrievePoseExamples({ ownerId: H.ownerId, traceId: "trace-k", poseKeys: [item.poseKey] }, deps);
    const adopted = record.outcome === "adopted" ? topTwo(search.selectPoseExamples(traits, rows)) : [];
    assert.equal(record.adopted, adopted.length, item.id);
    assert.equal(text === null, record.outcome !== "adopted", `${item.id}: no text means the fixed examples stay`);
    const { expect } = item;
    if (expect.outcome) assert.equal(record.outcome, expect.outcome, item.id);
    if (expect.fallback) assert.equal(text, null, `${item.id}: falls back`);
    if (expect.outcome === "no_query") assert.equal(embeddings, before, `${item.id}: nothing is embedded`);
    for (const key of expect.adopts ?? []) assert.ok(adopted.includes(key), `${item.id}: ${key} among ${adopted.join(", ")}`);
    for (const key of expect.excludes ?? []) assert.ok(!adopted.includes(key), `${item.id}: ${key} is not adopted`);
    if (expect.tiedAtFullAgreementAtLeast) {
      const tied = search.selectPoseExamples(traits, rows).filter((row) => row.agreement === 1).length;
      assert.ok(tied >= expect.tiedAtFullAgreementAtLeast, `${item.id}: ${tied} seeds tie at full agreement`);
    }
    if (expect.passesOpposite) {
      // Known limit: the seed of the opposite side passes the filter with the same score as a plain standing seed.
      const passed = search.selectPoseExamples(traits, rows);
      const opposite = passed.find((row) => row.seedKey === expect.passesOpposite);
      assert.ok(opposite, `${item.id}: the opposite-side seed passes the filter`);
      assert.equal(opposite.agreement, passed[0].agreement, `${item.id}: and ties with the best row`);
    }
    // Only reviewed seed meanings and fixed vocabulary reach the prompt.
    if (text) assert.doesNotMatch(text, /trace-k|11111111-1111|example_id|similarity/, item.id);
    tally[text === null ? "fallback" : "adopted"] += 1;
    if (item.knownLimit) tally.knownLimit += 1;
  }
  assert.deepEqual(tally, { cases: 11, adopted: 8, fallback: 3, knownLimit: 2 });
});

test("two people: each person's examples are labelled with that person, and swapping the people swaps the labels", async (t) => {
  const { search, rows } = await load();
  const fixture = H.readJson(path.join(H.FIXTURE_DIR, "photo-pose-observations.json"));
  t.mock.method(console, "info", () => {});
  const key = (id) => fixture.cases.find((item) => item.id === id).poseKey;
  const deps = { sb: { rpc: () => ({ abortSignal: async () => ({ data: rows, error: null }) }) }, embed: async () => ({ vector: [1] }) };
  const read = async (poseKeys) => {
    const { text, summary } = await search.retrievePoseExamples({ ownerId: H.ownerId, traceId: "trace-k", poseKeys }, deps);
    return { summary, people: text.split("\n").slice(1).map((line) => [Number(line.match(/^- close to person (\d)/)[1]), line.replace(/^- close to person \d /, "")]) };
  };
  const sitter = key("chair_sit_full_body"), kneeler = key("kneel_right_knee");
  const first = await read([sitter, kneeler]);
  const second = await read([kneeler, sitter]);
  // Two seated seeds are close; only one seed kneels on one knee.
  assert.deepEqual([first.summary.people, first.summary.queried, first.summary.adopted], [2, 2, 3]);
  assert.deepEqual(first.people.map(([person]) => person), [1, 1, 2]);
  assert.deepEqual(second.people.map(([person]) => person), [1, 2, 2]);
  const of = (result, person) => result.people.filter(([n]) => n === person).map(([, rest]) => rest);
  assert.deepEqual(of(first, 1), of(second, 2), "the seated person's examples follow the seated person");
  assert.deepEqual(of(first, 2), of(second, 1), "the kneeling person's examples follow the kneeling person");
  assert.match(of(first, 1).join("\n"), /seated on a chair/);
  assert.match(of(first, 2).join("\n"), /kneeling on the right knee/);
  // One readable person and one unreadable person: only the readable one is searched.
  const mixed = await read([key("too_little_visible"), sitter]);
  assert.deepEqual([mixed.summary.queried, mixed.people.map(([person]) => person)], [1, [2, 2]]);
});
