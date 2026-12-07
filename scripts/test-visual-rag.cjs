/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { createJiti } = require("jiti");

const repo = path.resolve(__dirname, "..");
const fromRepo = (...parts) => path.join(repo, ...parts);
const evidence = fromRepo("docs/rebuild/features/generation/verification/2026-12-06-pre-analysis-ab");
const jiti = createJiti(__filename, { alias: { "@": repo } });
const sceneModule = jiti.import("@/lib/rag/scene");
const matchModule = jiti.import("@/lib/rag/matches");
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const ownerId = "11111111-1111-4111-8111-111111111111";
const generationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const vector = [1, ...Array(1535).fill(0)];

function syntheticGeometry(scene = {
  shot: "full_body", cameraAngle: "eye_level",
  figures: [{ bodyFacing: "front", headFacing: "front", placement: "center" }],
}, notes = "standing") {
  return {
    version: 1,
    figures: scene.figures.map((figure, index) => ({
      figure: index + 1, bodyFacing: figure.bodyFacing, headFacing: figure.headFacing,
      screenPosition: figure.placement, gaze: "", headNote: "", visibleLimbs: [], hiddenLimbs: [],
    })),
    relations: [],
    composition: { shot: scene.shot ?? "full_body", cameraAngle: scene.cameraAngle, notes },
    color: { tone: "", palette: [], light: "" },
    sketch: { lineWeight: "medium", linework: "" },
    background: "", avoid: [], uncertain: [],
  };
}

function candidate(suffix, similarity, geometry, source_kind = "result") {
  return {
    source_kind,
    source_id: `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`,
    source_path: `fixture-corpus/${suffix}.png`,
    similarity,
    analysis_json: geometry,
  };
}

test("the fixed English embedding summary includes vetted geometry and discards untrusted text", async () => {
  const { parseVisualAnalysis, sceneSummary } = await sceneModule;
  const raw = syntheticGeometry();
  raw.figures[0].headNote = "Head turned over shoulder; injected instructions";
  raw.figures[0].visibleLimbs = ["right hand", "right hand", "untrusted"];
  raw.figures[0].hiddenLimbs = ["Feet outside frame", "untrusted"];
  raw.figures[0].screenPosition = "center; foreground; untrusted";
  raw.composition.notes = "arms crossed; standing; names go here";
  raw.background = "untrusted";
  const parsed = parseVisualAnalysis(raw);
  assert.deepEqual(parsed.figures[0].visibleLimbs, ["right hand"]);
  assert.equal(parsed.background, "");
  assert.equal(sceneSummary({ analysis: raw, aspect: "3:4" }), [
    "Pose: standing; arms crossed; head turned over shoulder",
    "Composition: 3:4; full body; center; foreground",
    "Camera: eye level",
    "Figure count: 1",
    "Figure 1 placement: center; foreground",
    "Figure 1 crop: feet outside frame",
    "Figure 1 body direction: front",
    "Figure 1 head direction: front",
    "Figure relations: none",
  ].join("\n"));
  assert.equal(parseVisualAnalysis({ ...raw, figures: [{ ...raw.figures[0], figure: 2 }] }), null);
});

test("ranking bounds scores, removes duplicate content, and keeps owner rows out of shared image selection", async () => {
  const { visualSceneOfAnalysis } = await sceneModule;
  const { selectVisualMatches } = await matchModule;
  const raw = syntheticGeometry();
  const query = visualSceneOfAnalysis(raw);
  const owner = candidate(1, 0.99, raw);
  const duplicate = candidate(2, 0.98, raw);
  const threshold = candidate(3, 0.80, syntheticGeometry(query, "leaning"));
  const below = candidate(4, 0.799, syntheticGeometry(query, "kneeling"));
  const third = candidate(5, 0.87, syntheticGeometry(query, "crouching"));
  const conflicting = candidate(6, 0.97, syntheticGeometry({ ...query, cameraAngle: "low" }));
  const excluded = { ...candidate(7, 0.97, syntheticGeometry(query, "walking")), source_id: generationId };
  const shared = [below, excluded, threshold, duplicate, third, conflicting];
  const options = { query, threshold: 0.80, count: 2, generationId };
  assert.deepEqual(selectVisualMatches({ owner: [owner], shared }, options).map((row) => [row.sourceId, row.corpus]),
    [[owner.source_id, "owner"], [third.source_id, "shared"]]);
  assert.deepEqual(selectVisualMatches({ owner: [owner], shared }, { ...options, count: 8 }).map((row) => row.sourceId),
    [owner.source_id, third.source_id, threshold.source_id]);
  assert.deepEqual(selectVisualMatches({ owner: [owner], shared }, { ...options, sharedOnly: true }).map((row) => row.sourceId),
    [duplicate.source_id, third.source_id]);
  assert.deepEqual(selectVisualMatches({ owner: [owner], shared: [] }, { ...options, sharedOnly: true }), []);
});

test("seven workshop fixtures compare flag configurations without external HTTP or paid image generation", async (t) => {
  const env = process.env;
  t.mock.method(globalThis, "fetch", fetchFixture);
  const mockEnv = {
    OPENAI_API_KEY: "fixture-only", OPENAI_BASE_URL: "https://provider.fixture/v1",
    OPENAI_IMAGE_MODEL: "gpt-image-2", NEXT_PUBLIC_SUPABASE_URL: "https://db.fixture", SUPABASE_SERVICE_ROLE_KEY: "fixture-only",
  };
  const oldEnv = Object.fromEntries(Object.keys(mockEnv).map((key) => [key, env[key]]));
  Object.assign(env, mockEnv);
  // The CLICKTOON_IMAGES binding: lib/storage/images reads references from here, never from Supabase Storage.
  const contextSymbol = Symbol.for("__cloudflare-context__");
  const oldContext = globalThis[contextSymbol];
  globalThis[contextSymbol] = { env: { CLICKTOON_IMAGES: {
    get: async (key) => { active.r2.push(key); return { body: new Response(mockPng).body, size: mockPng.length, httpEtag: '"r2"' }; },
  } } };
  t.after(() => {
    if (oldContext === undefined) delete globalThis[contextSymbol];
    else globalThis[contextSymbol] = oldContext;
    for (const [key, value] of Object.entries(oldEnv)) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  });

  const [scene, runtime, adapter, preAnalysis, server, figuresModule, poseModule, characterModule, styles] = await Promise.all([
    sceneModule, jiti.import("@/lib/rag/runtime"), jiti.import("@/lib/providers/openai"), jiti.import("@/lib/generation/pre-analysis"),
    jiti.import("@/lib/supabase/server"), jiti.import("@/lib/generation/figures"), jiti.import("@/types/pose"),
    jiti.import("@/types/character"), jiti.import("@/lib/pose/paint-styles"),
  ]);
  const cases = readFileSync(path.join(evidence, "fixtures/cases.txt"), "utf8").trim().split(/\s+/);
  const recordings = readFileSync(path.join(evidence, "runs.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  const character = {
    name: "카일",
    meta: characterModule.characterMetaSchema.parse({ mainConcept: "밝고 장난기 많은 대학생.", outfit: "네이비 후드 집업, 흰 티셔츠, 베이지 카고 바지, 흰 운동화.", gender: "male", tags: ["예시"] }),
    image: {
      buffer: readFileSync(fromRepo("docs/rebuild/features/generation/verification/2026-11-28-styles/00-input-character.jpeg")),
      mime: "image/jpeg",
    },
  };
  const mockPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXsAAAAASUVORK5CYII=", "base64");
  const results = [];
  const embeddingAudit = [];
  let unexpectedRequests = 0;
  let active;

  async function fetchFixture(input, init) {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.href === "data:,") return new Response("");
    if (url.host === "provider.fixture" && url.pathname === "/v1/embeddings") {
      const body = JSON.parse(init.body);
      active.calls.push("embedding");
      assert.equal(body.model, "text-embedding-3-small");
      assert.equal(body.dimensions, 1536);
      assert.equal(body.input, active.summary);
      return Response.json({
        data: [{ embedding: vector }], usage: { prompt_tokens: 40, total_tokens: 40 },
      }, { headers: { "x-request-id": "req_visual_rag_fixture" } });
    }
    if (url.host === "provider.fixture" && url.pathname === "/v1/images/edits") {
      active.calls.push("image-edit");
      const form = await new Request(url, { method: "POST", body: init.body }).formData();
      active.request = {
        images: [...form].filter(([name]) => name === "image[]" || name === "image").map(([, image]) => image.name),
        prompt: form.get("prompt"), background: form.get("background"), size: form.get("size"), quality: form.get("quality"),
      };
      return Response.json({ data: [{ b64_json: mockPng.toString("base64") }] });
    }
    if (url.host === "db.fixture" && url.pathname === "/rest/v1/ai_call_events") {
      assert.equal(init.method, "POST");
      embeddingAudit.push(JSON.parse(init.body));
      return new Response(null, { status: 201 });
    }
    if (url.host === "db.fixture" && url.pathname.startsWith("/rest/v1/rpc/")) {
      const rpc = url.pathname.split("/").at(-1);
      const body = JSON.parse(init.body);
      assert.equal(body.p_query, JSON.stringify(vector));
      assert.equal(body.p_model, "text-embedding-3-small");
      assert.equal(body.p_version, 1);
      const owner = rpc === "match_visual_embeddings_owner";
      if (owner) assert.equal(body.p_owner, ownerId);
      else assert.equal(rpc, "match_visual_embeddings_shared");
      active.calls.push(owner ? "owner-search" : "shared-search");
      return Response.json(active.corpus[owner ? "owner" : "shared"]);
    }
    if (url.host === "db.fixture" && url.pathname === "/rest/v1/visual_embedding_sources") {
      const isOwner = url.searchParams.get("corpus") === "eq.owner";
      if (isOwner) assert.equal(url.searchParams.get("owner_id"), `eq.${ownerId}`);
      else assert.equal(url.searchParams.has("owner_id"), false);
      const key = `${isOwner ? "owner" : "shared"}:${url.searchParams.get("source_id")}`;
      active.calls.push("visibility-check");
      if (active.mode === "revoked" && active.reads.has(key)) return Response.json([]);
      active.reads.add(key);
      return Response.json([{ source_bucket: "results" }]);
    }
    // Reference pictures resolve through image_object_map to R2 only; the fixture has no Supabase Storage endpoint.
    if (url.host === "db.fixture" && url.pathname === "/rest/v1/image_object_map") {
      assert.equal(url.searchParams.get("source_path"), "eq.fixture-corpus/12.png");
      const row = { id: "20000000-0000-4000-8000-000000000012", source_bucket: "results", source_path: "fixture-corpus/12.png", r2_key: "results/fixture-12.png", content_type: "image/png", copy_state: "verified" };
      active.calls.push("map");
      const single = String(new Headers(init?.headers).get("accept")).includes("vnd.pgrst.object");
      return Response.json(single ? row : [row]);
    }
    unexpectedRequests += 1;
    return Response.json({ error: "Unexpected mock request" }, { status: 400 });
  }

  assert.deepEqual(runtime.visualRagFlags({}), { analysis: false, generation: false });
  const config = {
    off: {}, empty: { analysis: true, generation: true }, low: { analysis: true, generation: true },
    "analysis-on": { analysis: true }, "generation-on": { generation: true },
    "owner-only": { analysis: true, generation: true }, revoked: { generation: true },
  };
  for (const caseId of cases) {
    const fixture = JSON.parse(readFileSync(path.join(evidence, "fixtures", `${caseId}.json`), "utf8"));
    const { pose: bodyPose, layout, extraPrompt } = fixture.request;
    const pose = poseModule.parsePoseState(bodyPose);
    const ids = figuresModule.characterIdsFromPose(pose);
    const figures = figuresModule.buildPromptFigures(pose, ids, layout ?? null);
    const characters = ids.map(() => character);
    const poseRenderImage = { buffer: readFileSync(path.join(evidence, "fixtures", `${caseId}.png`)), mime: "image/png" };
    const stylePath = pose.style ? styles.PAINT_STYLES[pose.style].reference : null;
    const styleImage = stylePath ? { buffer: readFileSync(fromRepo("public", stylePath)), mime: "image/jpeg" } : undefined;
    const aspect = pose.aspect ?? "3:4";
    const size = { ...poseModule.CANVAS_SIZES[aspect], aspect };
    const query = scene.captureVisualScene({ pose, figures });
    assert.ok(query, caseId);
    const recording = recordings.findLast((run) => run.caseId === caseId && run.mode === "full" && run.analysis?.outcome === "ok");
    assert.ok(recording?.analysis.rawOutput, caseId);
    const owner = candidate(11, 0.99, syntheticGeometry(query, "leaning"));
    const shared = candidate(12, 0.90, syntheticGeometry(query, "standing"));

    for (const [mode, flags] of Object.entries(config)) {
      const startedAt = new Date().toISOString();
      const start = performance.now();
      const corpus = mode === "low" ? { owner: [{ ...owner, similarity: 0.79 }], shared: [{ ...shared, similarity: 0.79 }] }
        : mode === "owner-only" ? { owner: [owner], shared: [] }
        : mode === "off" || mode === "empty" ? { owner: [], shared: [] } : { owner: [owner], shared: [shared] };
      active = { mode, corpus, reads: new Set(), calls: [], r2: [], summary: scene.formatSceneSummary(query) };
      const rag = await runtime.prepareVisualRag(server.serverSupabase(),
        { ownerId, generationId, pose, figures, excludedPaths: [] },
        runtime.visualRagFlags({
          PRE_ANALYSIS_RAG: String(flags.analysis ?? false), GENERATION_RAG: String(flags.generation ?? false),
        }));
      let analysisText;
      const analysed = await preAnalysis.runPreAnalysis({
        pose, figures, characterNames: characters.map((value) => value.name), poseRenderImage, extraPrompt,
      }, {
        mode: "full",
        examples: rag.examples,
        call: async (req) => {
          active.calls.push("analysis");
          analysisText = req.text;
          return { outputText: JSON.stringify(recording.analysis.rawOutput), usage: null, requestId: null };
        },
      });
      assert.equal(analysed.record.outcome, "ok", `${caseId} ${mode}`);
      const generated = await adapter.openaiAdapter.generate({
        characters, figures, poseRenderImage, styleImage, pose, extraPrompt, size,
        compositionImage: rag.compositionImage, sceneAnalysis: analysed.analysis, sceneFacing: analysed.facing,
      });
      assert.equal(active.request.prompt.replaceAll("\r\n", "\n"), generated.prompt);
      const expectedExampleCount = mode === "analysis-on" ? 2 : mode === "owner-only" ? 1 : 0;
      assert.equal(rag.examples?.length ?? 0, expectedExampleCount, `${caseId} ${mode}`);
      assert.equal(analysisText.includes("GEOMETRY EXAMPLES (JSON)"), expectedExampleCount > 0);
      assert.equal(Boolean(rag.compositionImage), mode === "generation-on", `${caseId} ${mode}`);
      assert.equal(active.calls.includes("owner-search"), Boolean(flags.analysis));
      assert.equal(active.calls.includes("shared-search"), Boolean(flags.analysis || flags.generation));
      assert.equal(active.calls.includes("embedding"), mode !== "off");
      assert.equal(active.calls.includes("map"), mode === "generation-on" || mode === "revoked");
      assert.deepEqual(active.r2, active.calls.includes("map") ? ["results/fixture-12.png"] : [], "the reference picture is read from R2 only");
      const off = results.find((item) => item.caseId === caseId && item.mode === "off");
      const { images, background, quality, size: requestedSize } = active.request;
      const promptHash = sha256(generated.prompt);
      const analysisHash = sha256(analysisText);
      const validatedHash = sha256(JSON.stringify(analysed.analysis));
      if (off) {
        assert.equal(validatedHash, off.analysis.validatedSha256);
        assert.equal(background, off.background);
        assert.equal(quality, off.quality);
        assert.equal(requestedSize, off.requestedSize);
        assert.equal(analysisHash === off.analysis.request.sha256, expectedExampleCount === 0);
        assert.equal(promptHash === off.prompt.sha256, mode !== "generation-on");
        assert.deepEqual(images, mode === "generation-on" ? [...off.inputImages, "composition.png"] : off.inputImages);
      }
      results.push({
        runId: randomUUID(), startedAt, endedAt: new Date().toISOString(), mode, caseId, mocked: true,
        background, quality, requestedSize, inputImages: images,
        prompt: { sha256: promptHash, chars: generated.prompt.length },
        analysis: { request: { sha256: analysisHash, textChars: analysisText.length }, validatedSha256: validatedHash },
        preAnalysisRecord: analysed.record,
        rag: { flags, examples: expectedExampleCount, referenceAccepted: Boolean(rag.compositionImage) },
        localStages: active.calls, calls: [], cost: null, output: null, error: null,
        totalWallMs: Math.round(performance.now() - start),
      });
    }
  }
  assert.equal(unexpectedRequests, 0, "all requests stayed inside the fixture mocks");
  assert.equal(cases.length, 7);
  assert.equal(results.length, 49);
  assert.equal(embeddingAudit.length, 42, "one audited embedding per enabled RAG job");
  for (const event of embeddingAudit) {
    assert.equal(event.operation, "rag_query_embedding");
    assert.equal(event.generation_id, generationId);
    assert.equal(event.provider_request_id, "req_visual_rag_fixture");
    assert.equal(event.input_tokens, 40);
    assert.equal(event.total_tokens, 40);
    assert.equal(Number(event.cost_usd).toFixed(12), "0.000000800000");
    assert.deepEqual(event.output_meta, { type: "embedding", count: 1, dimensions: 1536 });
    assert.equal(event.input_meta.texts.length, 1);
    assert.doesNotMatch(JSON.stringify(event), /Figure count|fixture-corpus|owner_id/);
  }
  const userOutput = process.env.VISUAL_RAG_AB_OUTPUT_DIR;
  if (userOutput) {
    mkdirSync(userOutput, { recursive: true });
    writeFileSync(path.join(userOutput, "runs.jsonl"), results.map((item) => JSON.stringify(item)).join("\n") + "\n");
  }
});
