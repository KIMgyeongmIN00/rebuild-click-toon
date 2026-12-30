/* eslint-disable @typescript-eslint/no-require-imports */
// Sprint K offline evaluation harness (no `test-` prefix: `npm test` does not run this file by itself).
// It loads the captured and the synthetic scenes and drives the real worker path (runGeneration) with
// every outside request answered locally. No network, no database, no paid model call.
// Used by scripts/test-quality-eval-*.cjs.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { createJiti } = require("jiti");

const repo = path.resolve(__dirname, "..");
const fromRepo = (...parts) => path.join(repo, ...parts);
const jiti = createJiti(__filename, { alias: { "@": repo } });
const CAPTURED_DIR = fromRepo("docs/rebuild/features/generation/verification/2026-12-06-pre-analysis-ab");
const FIXTURE_DIR = fromRepo("scripts/fixtures/quality-eval");
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const DEG = Math.PI / 180;

const ownerId = "11111111-1111-4111-8111-111111111111";
const generationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const leadCharacterId = "22222222-2222-4222-8222-222222222222";
const vector = [1, ...Array(1535).fill(0)];
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXsAAAAASUVORK5CYII=", "base64");

const MODES = ["off", "facing", "full"];
/** 3 analysis modes x PRE_ANALYSIS_RAG x GENERATION_RAG. */
const CONDITIONS = MODES.flatMap((mode) => [false, true].flatMap((analysisRag) =>
  [false, true].map((generationRag) => ({ mode, analysisRag, generationRag, id: `${mode}|a${Number(analysisRag)}|g${Number(generationRag)}` }))));

/** A model answer that agrees with the server's own geometry: what a correct analysis would say. */
function truthfulAnalysis(query, notes = "standing") {
  return {
    version: 1,
    figures: query.figures.map((figure, index) => ({
      figure: index + 1, bodyFacing: figure.bodyFacing, headFacing: figure.headFacing,
      screenPosition: figure.placement, gaze: "", headNote: "", visibleLimbs: [], hiddenLimbs: [],
    })),
    relations: [],
    composition: { shot: query.shot ?? "full_body", cameraAngle: query.cameraAngle, notes },
    color: { tone: "", palette: [], light: "" },
    sketch: { lineWeight: "medium", linework: "" },
    background: "", avoid: [], uncertain: [],
  };
}

function corpusRow(suffix, similarity, analysis, kind = "result") {
  return {
    source_kind: kind,
    source_id: `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`,
    source_path: `fixture-corpus/${suffix}.png`,
    similarity,
    analysis_json: analysis,
  };
}

async function loadModules() {
  const [pose, figures, scene, presets, rig, facing, preAnalysis, run, feedback, styles] = await Promise.all([
    jiti.import("@/types/pose"), jiti.import("@/lib/generation/figures"), jiti.import("@/lib/rag/scene"),
    jiti.import("@/lib/pose/ultimate-rig-presets"), jiti.import("@/lib/pose/ultimate-rig"),
    jiti.import("@/lib/generation/scene-facing"), jiti.import("@/lib/generation/pre-analysis"),
    jiti.import("@/lib/generation/run"), jiti.import("@/lib/server/result-feedback"), jiti.import("@/lib/pose/paint-styles"),
  ]);
  return { pose, figures, scene, presets, rig, facing, preAnalysis, run, feedback, styles };
}

/**
 * Seven captured workshop requests (with the recorded analysis answer of the paid 2026-12-06 run)
 * and the synthetic scenes of this sprint (with an answer derived from the rig).
 */
async function loadScenes(modules) {
  const M = modules ?? await loadModules();
  const recordings = readFileSync(path.join(CAPTURED_DIR, "runs.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  const caseIds = readFileSync(path.join(CAPTURED_DIR, "fixtures/cases.txt"), "utf8").trim().split(/\s+/);
  const prepare = (base) => {
    const pose = M.pose.parsePoseState(base.poseBody);
    const ids = M.figures.characterIdsFromPose(pose);
    const figures = M.figures.buildPromptFigures(pose, ids, base.layout);
    const query = M.scene.captureVisualScene({ pose, figures });
    assert.ok(query, `${base.id}: the scene gives a search query`);
    return { ...base, pose, characterIds: ids, figures, query };
  };
  const captured = caseIds.map((id) => {
    const fixture = readJson(path.join(CAPTURED_DIR, "fixtures", `${id}.json`));
    const recording = recordings.findLast((row) => row.caseId === id && row.mode === "full" && row.analysis?.outcome === "ok");
    assert.ok(recording?.analysis.rawOutput, `${id}: recorded analysis answer`);
    return prepare({
      id, source: "captured", label: fixture.label, expect: fixture.expect,
      poseBody: fixture.request.pose, layout: fixture.request.layout ?? null, extraPrompt: fixture.request.extraPrompt ?? null,
      analysisRaw: recording.analysis.rawOutput, characters: { kyle: { name: "카일", mainConcept: "밝고 장난기 많은 대학생.", outfit: "네이비 후드 집업.", gender: "male" } },
    });
  });
  const file = readJson(path.join(FIXTURE_DIR, "synthetic-scenes.json"));
  const synthetic = file.scenes.map((spec) => {
    const poseBody = {
      ...M.pose.DEFAULT_POSE,
      figures: spec.figures.map((figure) => ({
        id: figure.id, characterId: figure.character, bones: {},
        ultimateRigPose: M.presets.ultimatePoseForPreset(M.presets.ULTIMATE_RIG_PRESETS.find((preset) => preset.id === figure.preset)),
        position: figure.position, rotationY: figure.rotationYDeg * DEG, scale: 1,
      })),
      style: "color_cel", renderMode: "color", background: "white", aspect: spec.aspect,
      distortion: { type: "none", strength: 0.5 }, camera: spec.camera,
    };
    const scene = prepare({
      id: spec.id, source: "synthetic", label: spec.label, expect: spec.expect, poseBody, layout: null, extraPrompt: null,
      characters: file.characters,
    });
    return { ...scene, analysisRaw: truthfulAnalysis(scene.query) };
  });
  return [...captured, ...synthetic];
}

/** Rig geometry of a prepared scene: one entry per placed figure plus the camera angle. */
function sceneGeometry(M, scene) {
  return {
    cameraAngle: M.facing.cameraAngle(scene.pose.camera).angle,
    figures: scene.pose.figures.filter((figure) => figure.characterId).map((figure) => {
      const geometry = M.facing.figureGeometry(figure, scene.pose.camera);
      return { body: geometry.body.facing, head: geometry.head.facing, source: geometry.body.source };
    }),
  };
}

/** One owner row and one shared row that match the scene: above both thresholds. */
function matchingCorpus(scene) {
  return {
    owner: [corpusRow(11, 0.99, truthfulAnalysis(scene.query, "leaning"))],
    shared: [corpusRow(12, 0.9, truthfulAnalysis(scene.query, "standing"))],
  };
}

const ENV = {
  OPENAI_API_KEY: "fixture-only", OPENAI_BASE_URL: "https://provider.fixture/v1",
  NEXT_PUBLIC_SUPABASE_URL: "https://db.fixture", SUPABASE_SERVICE_ROLE_KEY: "fixture-only",
  APP_URL: "https://app.fixture",
  // The evaluated versions are the code defaults (lib/providers/models.ts), never a shell override.
  OPENAI_IMAGE_MODEL: undefined, OPENAI_ANALYSIS_MODEL: undefined, OPENAI_POSE_MODEL: undefined, PRE_ANALYSIS_ENABLED: undefined,
};

/**
 * Installs the local stand-ins for one test and returns `run(scene, condition, options)`, which
 * executes the worker's runGeneration. `options.corpus` is what the vector search returns,
 * `options.analysisAnswer` replaces the scene's analysis answer (a string is sent as is).
 */
async function createRunner(t, modules) {
  const M = modules ?? await loadModules();
  const saved = Object.fromEntries([...Object.keys(ENV), "PRE_ANALYSIS_MODE", "PRE_ANALYSIS_RAG", "GENERATION_RAG"].map((key) => [key, process.env[key]]));
  const setEnv = (values) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  setEnv(ENV);
  const contextSymbol = Symbol.for("__cloudflare-context__");
  const oldContext = globalThis[contextSymbol];
  let active;
  globalThis[contextSymbol] = { env: { CLICKTOON_IMAGES: {
    get: async (key) => { active.r2.push(key); return { body: new Response(png).body, size: png.length, httpEtag: '"r2"' }; },
    put: async () => {},
    delete: async () => {},
  } } };
  const silence = (method) => t.mock.method(console, method, (...args) => { active?.logs.push([method, ...args]); });
  silence("info"); silence("error"); silence("warn");
  const row = (body, init) => Response.json(String(new Headers(init?.headers).get("accept")).includes("vnd.pgrst.object") ? body : [body]);

  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.href === "data:,") return new Response("");
    const count = (name) => { active.calls[name] = (active.calls[name] ?? 0) + 1; };
    if (url.host === "app.fixture" && url.pathname.startsWith("/styles/ref/")) {
      count("style");
      return new Response(readFileSync(fromRepo("public", url.pathname)), { headers: { "content-type": "image/jpeg" } });
    }
    if (url.host === "provider.fixture" && url.pathname === "/v1/embeddings") {
      count("embedding");
      return Response.json({ data: [{ embedding: vector }], usage: { prompt_tokens: 40, total_tokens: 40 } });
    }
    if (url.host === "provider.fixture" && url.pathname === "/v1/responses") {
      count("analysis");
      const body = JSON.parse(init.body);
      active.analysisModel = body.model;
      active.analysisText = body.input[0].content.find((part) => part.type === "input_text").text;
      const answer = active.analysisAnswer;
      // `object: "response"` makes the SDK fill output_text, as the provider's answer does.
      return Response.json({
        object: "response",
        output: [{ type: "message", content: [{ type: "output_text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }] }],
        usage: { input_tokens: 1200, output_tokens: 300, total_tokens: 1500 },
      });
    }
    if (url.host === "provider.fixture" && url.pathname === "/v1/images/edits") {
      count("image");
      const form = await new Request(url, { method: "POST", body: init.body }).formData();
      active.request = {
        images: [...form].filter(([name]) => name === "image[]" || name === "image").map(([, image]) => image.name),
        prompt: String(form.get("prompt")).replaceAll("\r\n", "\n"), model: form.get("model"),
        background: form.get("background"), size: form.get("size"), quality: form.get("quality"),
      };
      return Response.json({ data: [{ b64_json: png.toString("base64") }] });
    }
    if (url.host !== "db.fixture") throw new Error(`unexpected request ${url.host}${url.pathname}`);
    if (url.pathname === "/rest/v1/ai_call_events") {
      active.events.push(JSON.parse(init.body));
      return new Response(null, { status: 201 });
    }
    const search = url.pathname.match(/match_visual_embeddings_(owner|shared)$/)?.[1];
    if (search) {
      count(`${search}Search`);
      return Response.json(active.corpus[search] ?? []);
    }
    if (url.pathname === "/rest/v1/visual_embedding_sources") {
      count("sourceCheck");
      return Response.json([{ source_bucket: "results" }]);
    }
    if (url.pathname === "/rest/v1/image_object_map") {
      const sourcePath = url.searchParams.get("source_path").slice(3);
      return row({ id: leadCharacterId, source_bucket: "results", source_path: sourcePath, r2_key: sourcePath, content_type: "image/png", copy_state: "verified" }, init);
    }
    if (url.pathname === "/rest/v1/generations") {
      return row({
        id: generationId, owner: ownerId, provider: "openai", kind: "pose", character_id: leadCharacterId,
        render_path: "renders/input.png", pose: active.scene.poseBody, figure_layout: active.scene.layout, extra_prompt: active.scene.extraPrompt,
      }, init);
    }
    if (url.pathname === "/rest/v1/character_assets") return Response.json([]);
    if (url.pathname === "/rest/v1/characters") {
      return Response.json(active.scene.characterIds.map((id) => {
        const { name, ...meta } = active.scene.characters[id];
        return { id, name, ref_path: `refs/${id}.png`, meta };
      }));
    }
    if (url.pathname === "/rest/v1/rpc/publish_image_object") return row({ published: true, previous_r2_key: null }, init);
    throw new Error(`unexpected request ${url.pathname}`);
  });

  t.after(() => {
    setEnv(saved);
    if (oldContext === undefined) delete globalThis[contextSymbol];
    else globalThis[contextSymbol] = oldContext;
  });

  return async function run(scene, condition, options = {}) {
    active = {
      scene, corpus: options.corpus ?? { owner: [], shared: [] }, analysisAnswer: options.analysisAnswer ?? scene.analysisRaw,
      calls: {}, events: [], r2: [], logs: [], request: null, analysisText: null, analysisModel: null,
    };
    setEnv({
      PRE_ANALYSIS_MODE: condition.mode, PRE_ANALYSIS_RAG: String(condition.analysisRag), GENERATION_RAG: String(condition.generationRag),
    });
    const started = performance.now();
    const out = await M.run.runGeneration(generationId);
    const state = active;
    assert.equal(state.request.prompt, out.prompt, "the image call received the returned prompt");
    return {
      condition, sceneId: scene.id, prompt: out.prompt, promptSha256: sha256(out.prompt), model: out.model, audit: out.audit,
      images: state.request.images, background: state.request.background, size: state.request.size, quality: state.request.quality,
      analysisText: state.analysisText, analysisModel: state.analysisModel, calls: state.calls, events: state.events,
      ragLines: state.logs.filter(([, scope]) => scope === "[rag] retrieval").length,
      feedbackRecord: M.feedback.generationRagRecord(out.audit),
      wallMs: Math.round(performance.now() - started),
    };
  };
}

/** Lines of `after` that are not in `before`, in order; `before` must be a subsequence of `after`. */
function addedLines(before, after) {
  const a = before.split("\n"), b = after.split("\n");
  const added = [];
  let i = 0;
  for (const line of b) {
    if (i < a.length && a[i] === line) i += 1;
    else added.push(line);
  }
  return i === a.length ? added : null;
}

module.exports = {
  repo, fromRepo, jiti, sha256, readJson, CAPTURED_DIR, FIXTURE_DIR, MODES, CONDITIONS, ownerId, generationId,
  loadModules, loadScenes, sceneGeometry, matchingCorpus, truthfulAnalysis, corpusRow, createRunner, addedLines,
};
