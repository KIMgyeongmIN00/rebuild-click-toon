/* eslint-disable @typescript-eslint/no-require-imports */
// Sprint K: two-figure composition, style and search-query checks on synthetic scenes.
// - every two-figure preset keeps its figures apart in the prompt and in the facing block
// - a style or background choice and the analysis mode do not interfere with each other
// - how much of a workshop scene the search query can tell apart (measured, with the limits pinned)
//   node --test scripts/test-quality-eval-duo-style.cjs
const assert = require("node:assert/strict");
const test = require("node:test");
const H = require("./quality-eval-harness.cjs");

const characters = [
  { name: "합성 인물 A", meta: { mainConcept: "합성 평가용 인물 A.", outfit: "회색 후드.", gender: "female", tags: [] } },
  { name: "합성 인물 B", meta: { mainConcept: "합성 평가용 인물 B.", outfit: "흰 셔츠.", gender: "male", tags: [] } },
];

async function load() {
  const [M, duo, prompt, character] = await Promise.all([
    H.loadModules(), H.jiti.import("@/components/pose-editor/ultimate-duo-presets"), H.jiti.import("@/lib/providers/prompt"),
    H.jiti.import("@/types/character"),
  ]);
  const cast = characters.map((item) => ({ name: item.name, meta: character.characterMetaSchema.parse(item.meta) }));
  const figure = (id, characterId, placed) => ({ id, characterId, bones: {}, ultimateRigPose: placed.pose, position: placed.position, rotationY: placed.rotationY, scale: 1 });
  const duoScene = (preset, [first, second] = ["a", "b"], over = {}) => M.pose.parsePoseState({
    ...M.pose.DEFAULT_POSE, figures: [figure("f1", first, preset.left), figure("f2", second, preset.right)],
    style: "color_cel", renderMode: "color", background: "white", ...over,
  });
  /** The prompt the worker would build for a scene in the facing mode (no model call). */
  const build = (pose, { facing = true, compositionImage = false } = {}) => {
    const ids = M.figures.characterIdsFromPose(pose);
    const figures = M.figures.buildPromptFigures(pose, ids, null);
    const used = ids.map((id) => cast[id === "a" ? 0 : 1]);
    const sceneFacing = facing ? M.preAnalysis.computeSceneFacing({ pose, figures, characterNames: used.map((c) => c.name), poseRenderImage: { buffer: Buffer.alloc(0), mime: "image/png" } }) : null;
    const style = pose.style ? M.styles.PAINT_STYLES[pose.style] : null;
    return { ids, figures, text: prompt.buildPrompt(used, figures, pose, undefined, Boolean(style?.reference), null, sceneFacing, compositionImage) };
  };
  return { M, presets: duo.ULTIMATE_DUO_PRESETS, duoScene, build };
}

const mappingLines = (text) => text.split("\n").filter((line) => /^- the .*mannequin .* — draw it as \[IMAGE \d\]\.$/.test(line));
const facingLines = (text) => {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.startsWith("BODY DIRECTION — "));
  return start < 0 ? [] : lines.slice(start + 1).filter((line) => line.startsWith("- "));
};

test("every two-figure preset: two separate figures, one mapping line and one facing line each", async () => {
  const { M, presets, duoScene, build } = await load();
  assert.equal(presets.length, 15);
  for (const preset of presets) {
    const pose = duoScene(preset);
    const { figures, text } = build(pose);
    const id = preset.id;
    assert.equal(figures.length, 2, id);
    assert.notEqual(figures[0].descriptor, figures[1].descriptor, `${id}: the two mannequins are told apart`);
    assert.match(text, /Draw exactly 2 figures — no more, no fewer\./, id);
    const mapping = mappingLines(text);
    assert.deepEqual(mapping.map((line) => line.match(/\[IMAGE (\d)\]/)[1]), ["1", "2"], `${id}: first figure is the first reference`);
    assert.ok(mapping[0].includes(figures[0].descriptor) && mapping[0].includes(characters[0].name), id);
    assert.ok(mapping[1].includes(figures[1].descriptor) && mapping[1].includes(characters[1].name), id);
    // The facing block names each figure with the same words as the mapping, in the same order.
    const facing = facingLines(text);
    const geometry = H.sceneGeometry(M, { pose });
    assert.equal(facing.length, 2, `${id}: one facing line per figure`);
    facing.forEach((line, i) => {
      assert.ok(line.startsWith(`- the mannequin ${figures[i].descriptor} ("${characters[i].name}"): `), `${id}: figure ${i + 1} label`);
      assert.equal(geometry.figures[i].source, "rig", id);
    });
    // The left figure is never described as further right than the right figure.
    assert.match(figures[0].descriptor, /LEFT|1st from the left/, id);
    assert.match(figures[1].descriptor, /RIGHT|2nd from the left/, id);
  }
});

test("two figures: identity follows the character, position follows the figure", async () => {
  const { presets, duoScene, build } = await load();
  for (const preset of presets) {
    const id = preset.id;
    const original = build(duoScene(preset));
    // The other character stands on the left: the references are renumbered by first appearance,
    // and each place is now drawn as the other character.
    const recast = build(duoScene(preset, ["b", "a"]));
    assert.deepEqual(recast.ids, ["b", "a"], id);
    assert.deepEqual(recast.figures.map((figure) => figure.descriptor), original.figures.map((figure) => figure.descriptor), `${id}: places unchanged`);
    assert.ok(mappingLines(recast.text)[0].includes(`"${characters[1].name}" — draw it as [IMAGE 1]`), `${id}: left place is B, B's reference is first`);
    assert.deepEqual(facingLines(recast.text).map((line) => line.split(": ").slice(1).join(": ")),
      facingLines(original.text).map((line) => line.split(": ").slice(1).join(": ")), `${id}: the directions stay with the places`);
    // One character on both figures: one reference, still two figures.
    const twin = build(duoScene(preset, ["a", "a"]));
    assert.deepEqual(twin.ids, ["a"], id);
    assert.match(twin.text, /plays 2 figures in this scene/, id);
    assert.match(twin.text, /Draw exactly 2 figures/, id);
    assert.deepEqual(mappingLines(twin.text).map((line) => line.match(/\[IMAGE (\d)\]/)[1]), ["1", "1"], id);
    assert.doesNotMatch(twin.text, /\[IMAGE 2\] is the CHARACTER REFERENCE/, id);
    assert.equal(facingLines(twin.text).length, 2, `${id}: both figures keep their own direction line`);
  }
});

test("style and background choices do not change the facing block, and the block does not change them", async () => {
  const { M, presets, duoScene, build } = await load();
  const { PAINT_STYLE_IDS, STYLE_IDS, PAINT_STYLES, currentStyleOf, renderModeForStyle } = M.styles;
  assert.deepEqual([STYLE_IDS.length, PAINT_STYLE_IDS.length], [17, 24], "17 current styles and 7 retired ones that old results still carry");
  const preset = presets.find((item) => item.id === "handshake");
  const blocks = new Set();
  let prompts = 0;
  for (const style of PAINT_STYLE_IDS) {
    assert.ok(STYLE_IDS.includes(currentStyleOf(style)), `${style}: a saved style still maps to a current one`);
    for (const background of ["auto", "white", "transparent"]) {
      const pose = duoScene(preset, ["a", "b"], { style, renderMode: renderModeForStyle(style), background });
      const off = build(pose, { facing: false }).text;
      const facing = build(pose).text;
      const id = `${style} ${background}`;
      const added = H.addedLines(off, facing);
      assert.ok(added, `${id}: the facing block only adds lines`);
      blocks.add(added.join("\n"));
      for (const text of [off, facing]) {
        // A retired style without a direction of its own (line_sketch) adds no style line.
        assert.equal(text.match(/^ART STYLE: /gm)?.length ?? 0, PAINT_STYLES[style].direction ? 1 : 0, `${id}: at most one style line`);
        assert.equal(text.match(/^BACKGROUND: /gm)?.length, 1, `${id}: one background line`);
        assert.equal(text.match(/^OUTPUT: /gm)?.length, 1, `${id}: one output line`);
        if (PAINT_STYLES[style].direction) assert.ok(text.includes(`ART STYLE: ${PAINT_STYLES[style].direction}.`), `${id}: the style's own direction`);
        assert.equal(/STYLE REFERENCE/.test(text), Boolean(PAINT_STYLES[style].reference), `${id}: sample picture only when the style has one`);
        prompts += 1;
      }
      // The composition reference is numbered after the pictures that are really sent.
      const withReference = build(pose, { compositionImage: true }).text;
      const pictures = 2 + 1 + Number(Boolean(PAINT_STYLES[style].reference)) + 1;
      assert.match(withReference, new RegExp(`^\\[IMAGE ${pictures}\\] is a COMPOSITION REFERENCE\\.`, "m"), `${id}: reference number`);
    }
  }
  assert.equal(blocks.size, 1, "the same facing block for all 24 styles and 3 backgrounds");
  assert.equal(prompts, 24 * 3 * 2);
});

test("worker run: the background choice and the style picture reach the image call as chosen", async (t) => {
  const M = await H.loadModules();
  const scenes = await H.loadScenes(M);
  const run = await H.createRunner(t, M);
  const scene = scenes.find((item) => item.id === "duo_swapped");
  const off = { mode: "facing", analysisRag: false, generationRag: true };
  const variant = (style, background) => ({
    ...scene, poseBody: { ...scene.poseBody, style, background, renderMode: M.styles.renderModeForStyle(style) },
  });
  const seen = {};
  for (const background of ["auto", "white", "transparent"]) {
    for (const style of ["color_cel", "color_basic", "line_basic", "mono_noir"]) {
      const result = await run(variant(style, background), off, { corpus: H.matchingCorpus(scene) });
      const hasSample = Boolean(M.styles.PAINT_STYLES[style].reference);
      assert.deepEqual(result.images, ["ref1.png", "ref2.png", "pose.png", ...(hasSample ? ["style.jpg"] : []), "composition.png"], `${style} ${background}`);
      assert.match(result.prompt, new RegExp(`^\\[IMAGE ${result.images.length}\\] is a COMPOSITION REFERENCE\\.`, "m"), `${style} ${background}`);
      seen[background] ??= new Set();
      seen[background].add(result.background);
    }
  }
  // One parameter value per choice, whatever the style: transparency is never left to the prompt alone.
  assert.deepEqual(Object.fromEntries(Object.entries(seen).map(([key, values]) => [key, [...values]])),
    { auto: ["opaque"], white: ["opaque"], transparent: ["transparent"] });
});

test("search query: what a workshop scene's query text can tell apart (measured limits)", async () => {
  const { M, presets, duoScene } = await load();
  const summaryOf = (pose) => {
    const ids = M.figures.characterIdsFromPose(pose);
    const query = M.scene.captureVisualScene({ pose, figures: M.figures.buildPromptFigures(pose, ids, null) });
    return query ? { query, text: M.scene.formatSceneSummary(query) } : null;
  };
  // Two-figure presets: contact and distance never enter the query.
  const duo = presets.map((preset) => ({ id: preset.id, ...summaryOf(duoScene(preset)) }));
  assert.ok(duo.every((item) => item.query.figures.length === 2 && item.query.relations.length === 0));
  const duoGroups = Map.groupBy(duo, (item) => item.text);
  const largest = [...duoGroups.values()].toSorted((a, b) => b.length - a.length)[0].map((item) => item.id);
  // Single presets, default camera, facing front.
  const singles = M.presets.ULTIMATE_RIG_PRESETS.map((preset) => summaryOf(M.pose.parsePoseState({
    ...M.pose.DEFAULT_POSE,
    figures: [{ id: "f1", characterId: "a", bones: {}, ultimateRigPose: M.presets.ultimatePoseForPreset(preset), position: [0, 0, 0], rotationY: 0, scale: 1 }],
  })).text);
  // Measured 2026-12-18 on sprint/quality (base 7479703). A change means the query template or the
  // pose tags changed: stored vectors must not be mixed (lib/rag/AGENTS.md) and sprint-K.md needs the new numbers.
  assert.deepEqual({
    duoPresets: duo.length, duoDistinctQueries: duoGroups.size, duoLargestGroup: largest,
    singlePresets: singles.length, singleDistinctQueries: new Set(singles).size,
  }, {
    duoPresets: 15, duoDistinctQueries: 7,
    duoLargestGroup: ["handshake", "high_five", "hug", "standoff", "attack_block", "kneel_look_up", "dance"],
    singlePresets: 43, singleDistinctQueries: 7,
  });
});
