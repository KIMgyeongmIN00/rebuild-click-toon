/* eslint-disable @typescript-eslint/no-require-imports */
// The one `[rag] retrieval` line per generation, its outcomes, and that it matches what the
// analysis and image calls were given. Every external request is a local stub.
//   node --test scripts/test-rag-logging.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { inspect } = require("node:util");
const test = require("node:test");
const { createJiti } = require("jiti");

const repo = path.resolve(__dirname, "..");
const jiti = createJiti(__filename, { alias: { "@": repo } });
const ownerId = "11111111-1111-4111-8111-111111111111";
const characterId = "22222222-2222-4222-8222-222222222222";
const generationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const vector = [1, ...Array(1535).fill(0)];
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXsAAAAASUVORK5CYII=", "base64");
const both = { analysis: true, generation: true };
const off = { analysis: false, generation: false };

let stub = {};
let events = [];
let rpcArgs = [];
let requests = [];
let pose;

const hang = (signal) => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason), { once: true }));
const dbError = () => Response.json({ code: "XX000", message: `broken for ${ownerId} at fixture-corpus/secret.png` }, { status: 500 });
const row = (body, init) => Response.json(String(new Headers(init?.headers).get("accept")).includes("vnd.pgrst.object") ? body : [body]);

async function fixtureFetch(input, init) {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.href === "data:,") return new Response("");
  requests.push(url.pathname);
  if (url.pathname === "/v1/embeddings") {
    if (stub.embedding === "error") return Response.json({ error: { message: "provider detail", code: "server_error" } }, { status: 500 });
    if (stub.embedding === "hang") return hang(init.signal);
    return Response.json({ data: [{ embedding: vector }], usage: { prompt_tokens: 40, total_tokens: 40 } });
  }
  if (url.pathname === "/v1/responses") {
    return Response.json({ object: "response", output: [{ type: "message", content: [{ type: "output_text", text: "{}" }] }] });
  }
  if (url.pathname === "/v1/images/edits") return Response.json({ data: [{ b64_json: png.toString("base64") }] });
  if (url.pathname === "/rest/v1/ai_call_events") {
    events.push(JSON.parse(init.body));
    return new Response(null, { status: 201 });
  }
  const search = url.pathname.match(/match_visual_embeddings_(owner|shared)$/)?.[1];
  if (search) {
    rpcArgs.push(JSON.parse(init.body));
    if (stub[search] === "error") return dbError();
    return Response.json(stub[search] ?? []);
  }
  if (url.pathname === "/rest/v1/visual_embedding_sources") {
    if (stub.source === "error") return dbError();
    return Response.json(stub.source === "revoked" ? [] : [{ source_bucket: "results" }]);
  }
  if (url.pathname === "/rest/v1/image_object_map") {
    const sourcePath = url.searchParams.get("source_path").slice(3);
    return row({ id: characterId, source_bucket: "results", source_path: sourcePath, r2_key: sourcePath, content_type: "image/png", copy_state: "verified" }, init);
  }
  if (url.pathname === "/rest/v1/generations") {
    return row({
      id: generationId, owner: ownerId, provider: "openai", kind: stub.kind ?? "pose", character_id: characterId,
      render_path: "renders/input.png", pose, figure_layout: null, extra_prompt: null,
    }, init);
  }
  if (url.pathname === "/rest/v1/characters") {
    return Response.json([{ id: characterId, name: "fixture", ref_path: "refs/input.png", meta: { mainConcept: "student" } }]);
  }
  if (url.pathname === "/rest/v1/rpc/publish_image_object") return row({ published: true, previous_r2_key: null }, init);
  throw new Error(`unexpected request ${url.pathname}`);
}

test("RAG retrieval logging", async (t) => {
  const env = {
    OPENAI_API_KEY: "fixture-only", OPENAI_BASE_URL: "https://provider.fixture/v1",
    NEXT_PUBLIC_SUPABASE_URL: "https://db.fixture", SUPABASE_SERVICE_ROLE_KEY: "fixture-only",
    PRE_ANALYSIS_MODE: "full", PRE_ANALYSIS_RAG: "false", GENERATION_RAG: "false", APP_URL: "",
  };
  Object.assign(process.env, env);
  globalThis[Symbol.for("__cloudflare-context__")] = { env: { CLICKTOON_IMAGES: {
    get: async (key) => {
      if (stub.image === "missing" && key.startsWith("fixture-corpus/")) return null;
      if (stub.image === "hang" && key.startsWith("fixture-corpus/")) return new Promise(() => {});
      return { body: new Response(png).body, size: png.length, httpEtag: '"r2"' };
    },
    put: async () => {},
    delete: async () => {},
  } } };

  const lines = [];
  const failures = [];
  t.mock.method(globalThis, "fetch", fixtureFetch);
  t.mock.method(console, "info", (...args) => lines.push(args));
  t.mock.method(console, "error", (...args) => failures.push(args));

  const [runtime, sceneModule, figuresModule, poseModule, server, run] = await Promise.all([
    jiti.import("@/lib/rag/runtime"), jiti.import("@/lib/rag/scene"), jiti.import("@/lib/generation/figures"),
    jiti.import("@/types/pose"), jiti.import("@/lib/supabase/server"), jiti.import("@/lib/generation/run"),
  ]);
  pose = poseModule.parsePoseState({
    ...poseModule.DEFAULT_POSE, figures: [{ ...poseModule.DEFAULT_POSE.figures[0], characterId }],
  });
  const figures = figuresModule.buildPromptFigures(pose, [characterId], null);
  const scene = sceneModule.captureVisualScene({ pose, figures });

  const candidate = (suffix, similarity, notes, cameraAngle = scene.cameraAngle) => ({
    source_kind: "result",
    source_id: `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`,
    source_path: `fixture-corpus/${suffix}.png`,
    similarity,
    analysis_json: {
      version: 1,
      figures: scene.figures.map((figure, i) => ({
        figure: i + 1, bodyFacing: figure.bodyFacing, headFacing: figure.headFacing,
        screenPosition: figure.placement, gaze: "", headNote: "", visibleLimbs: [], hiddenLimbs: [],
      })),
      relations: [],
      composition: { shot: scene.shot ?? "full_body", cameraAngle, notes },
      color: { tone: "", palette: [], light: "" }, sketch: { lineWeight: "medium", linework: "" },
      background: "", avoid: [], uncertain: [],
    },
  });
  const owner = [candidate(1, 0.912345678, "leaning")];
  const shared = [candidate(2, 0.887654321, "standing"), candidate(3, 0.5, "walking")];

  const retrieve = async (nextStub, flags = both, enabled = flags, input = {}) => {
    stub = nextStub;
    lines.length = failures.length = rpcArgs.length = requests.length = 0;
    const result = await runtime.prepareVisualRag(server.serverSupabase(),
      { ownerId, generationId, traceId: "trace-1", pose, figures, excludedPaths: [], ...input }, flags, enabled);
    if (!result.summary) return result;
    assert.equal(lines.length, 1, "one line per generation");
    assert.equal(lines[0][0], "[rag] retrieval");
    assert.deepEqual(lines[0][1], { generationId, traceId: "trace-1", ...result.summary });
    const logged = inspect([lines, failures], { depth: null });
    assert.doesNotMatch(logged, /fixture-corpus|11111111-1111|00000000-0000|Figure count|https?:|provider detail|broken for/);
    assert.doesNotMatch(inspect(lines[0][1]), /\[Object\]|\[Array\]/, "nothing is cut off at the default depth");
    return result;
  };
  const failedLogs = () => failures.filter(([scope]) => scope === "[rag retrieval failed]").map(([, fields]) => fields.stage);

  await t.test("flags off: no call, no line, no summary", async () => {
    const result = await retrieve({}, off);
    assert.deepEqual(result, {});
    assert.deepEqual([lines.length, failures.length, requests.length], [0, 0, 0]);
  });

  await t.test("adopted: counts, scopes and four-decimal scores", async () => {
    const { summary, examples, compositionImage } = await retrieve({ owner, shared });
    assert.equal(examples.length, 2);
    assert.ok(compositionImage);
    assert.deepEqual(rpcArgs.map((args) => args.p_min_similarity), [-1, -1]);
    const { durationMs, ...rest } = summary;
    assert.ok(durationMs >= 0);
    assert.deepEqual(rest, {
      paths: ["analysis", "generation"], outcome: "adopted", failedStages: [],
      ownerCandidates: 1, sharedCandidates: 1, analysisExamples: 2, referenceImage: true,
      analysis: { outcome: "adopted", threshold: 0.8, topSimilarity: 0.9123, similarities: [0.9123, 0.8877], scopes: ["owner", "shared"] },
      generation: { outcome: "adopted", threshold: 0.85, topSimilarity: 0.8877, similarities: [0.8877], scopes: ["shared"] },
    });
    assert.deepEqual(failedLogs(), []);
  });

  const quiet = [
    ["no_candidates", {}],
    ["below_threshold", { owner: [candidate(1, 0.79, "leaning")], shared: [candidate(2, 0.7, "standing")] }],
    ["filtered", { shared: [candidate(2, 0.95, "standing", scene.cameraAngle === "low" ? "high" : "low")] }],
    ["source_rejected", { owner, shared, source: "revoked" }],
  ];
  for (const [outcome, nextStub] of quiet) {
    await t.test(outcome, async () => {
      const { summary, examples, compositionImage } = await retrieve(nextStub);
      assert.equal(summary.outcome, outcome);
      assert.equal(examples?.length ?? 0, 0);
      assert.equal(compositionImage, undefined);
      assert.deepEqual([summary.failedStages, failedLogs()], [[], []]);
    });
  }

  await t.test("below_threshold keeps the best score; a score between the thresholds differs by path", async () => {
    assert.equal((await retrieve(quiet[1][1])).summary.analysis.topSimilarity, 0.79);
    const { summary } = await retrieve({ shared: [candidate(2, 0.82, "standing")] });
    assert.deepEqual([summary.outcome, summary.analysis.outcome, summary.generation.outcome, summary.generation.topSimilarity],
      ["adopted", "adopted", "below_threshold", 0.82]);
  });

  await t.test("no_query: the capture has no placed figure", async () => {
    const { summary } = await retrieve({}, both, both, { figures: [] });
    assert.equal(summary.outcome, "no_query");
    assert.equal(requests.length, 0);
  });

  const errors = [
    ["embedding", { embedding: "error" }],
    ["shared_search", { shared: "error" }],
    ["owner_search", { owner: "error" }],
    ["source_check", { owner, shared, source: "error" }],
  ];
  for (const [stage, nextStub] of errors) {
    await t.test(`error at ${stage}`, async () => {
      const { summary } = await retrieve(nextStub);
      assert.equal(summary.outcome, "error");
      assert.deepEqual(summary.failedStages, [stage]);
      assert.deepEqual(failedLogs(), [stage]);
      assert.equal(failures.find(([scope]) => scope === "[rag retrieval failed]")[1].generationId, generationId);
    });
  }

  await t.test("a failed owner search still adopts shared rows and names the stage", async () => {
    const { summary } = await retrieve({ owner: "error", shared });
    assert.deepEqual([summary.outcome, summary.failedStages, summary.ownerCandidates], ["adopted", ["owner_search"], null]);
  });

  await t.test("image download failure keeps the analysis examples", async () => {
    const { summary, compositionImage } = await retrieve({ owner, shared, image: "missing" });
    assert.equal(compositionImage, undefined);
    assert.deepEqual([summary.outcome, summary.generation.outcome, summary.failedStages], ["adopted", "error", ["image_download"]]);
    assert.deepEqual(failedLogs(), ["image_download"]);
  });

  await t.test("inactive: enabled in the environment but not usable here", async () => {
    const { summary } = await retrieve({}, off, both);
    assert.deepEqual([summary.outcome, summary.paths], ["inactive", ["analysis", "generation"]]);
    assert.equal(requests.length, 0);
  });

  await t.test("timeout names the stage in flight, within the budget", async () => {
    const { summary } = await retrieve({ embedding: "hang" });
    assert.deepEqual([summary.outcome, summary.failedStages], ["timeout", ["embedding"]]);
    assert.deepEqual(failedLogs(), ["embedding"]);
    assert.ok(summary.durationMs >= 3_900 && summary.durationMs < 6_000);
  });

  await t.test("timeout on the image keeps the adopted examples", async () => {
    const { summary, examples, compositionImage } = await retrieve({ owner, shared, image: "hang" });
    assert.equal(examples.length, 2);
    assert.equal(compositionImage, undefined);
    assert.deepEqual([summary.outcome, summary.generation.outcome, summary.failedStages], ["adopted", "timeout", ["image_download"]]);
  });

  const generate = async (nextStub, flags) => {
    stub = nextStub;
    lines.length = events.length = requests.length = 0;
    process.env.PRE_ANALYSIS_RAG = String(flags.analysis);
    process.env.GENERATION_RAG = String(flags.generation);
    const out = await run.runGeneration(generationId);
    const meta = (operation) => events.find((event) => event.operation === operation)?.input_meta;
    return {
      audit: out.audit, ragLines: lines.filter(([scope]) => scope === "[rag] retrieval"),
      exampleCount: meta("scene_analysis")?.example_count,
      referenceSent: meta("image_generation")?.images.some((image) => image.role === "rag_reference") ?? false,
      traces: new Set(events.map((event) => event.trace_id)),
    };
  };

  await t.test("runGeneration: the record matches what the model calls received", async () => {
    for (const flags of [both, { analysis: true, generation: false }, { analysis: false, generation: true }]) {
      const { audit, ragLines, exampleCount, referenceSent, traces } = await generate({ owner, shared }, flags);
      assert.equal(ragLines.length, 1);
      assert.equal(exampleCount, audit.rag.analysisExamples);
      assert.equal(exampleCount, flags.analysis ? 2 : 0);
      assert.equal(referenceSent, audit.rag.referenceImage);
      assert.equal(referenceSent, flags.generation);
      assert.deepEqual([...traces], [ragLines[0][1].traceId]);
    }
  });

  await t.test("runGeneration: flags off leaves no trace of RAG; concept art is inactive", async () => {
    const plain = await generate({ owner, shared }, off);
    assert.equal("rag" in plain.audit, false);
    assert.equal(plain.ragLines.length, 0);
    assert.equal(requests.some((url) => /embeddings|visual_embedding/.test(url)), false);
    const concept = await generate({ kind: "concept" }, both);
    assert.equal(concept.audit.rag.outcome, "inactive");
    assert.equal(concept.ragLines.length, 1);
  });
});
