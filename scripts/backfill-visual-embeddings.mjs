import { createHash, randomUUID } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import OpenAI from "openai";

const repo = fileURLToPath(new URL("../", import.meta.url));
const columns = "source_kind,source_id,source_bucket,source_path,owner_id,corpus,visibility";
const pageSize = 250;
const workersPerGroup = 4;
const limitMicros = 10_000_000;
const maxOutputTokens = 1600;
// 8,000 input tokens at up to $1.25/M, plus the 1,600-token output cap at $5/M.
const analysisReserve = 18_000;
// The provider limits one embedding input to 8,192 tokens at $0.02/M.
const embeddingReserve = 164;
const estimatePerImage = 3010;
const maxImageBytes = 20 * 1024 * 1024;
const rank = { public: 0, operator_curated: 1, private: 2 };
const usd = (micros) => micros / 1_000_000;
const integer = (n) => Number.isSafeInteger(n) && n >= 0;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function backfillPlan(sources, previouslyReserved = 0) {
  const counts = { public: 0, operator_curated: 0, private: 0 };
  for (const source of sources) {
    if (!Object.hasOwn(counts, source.visibility)) throw new Error("unexpected_source_visibility");
    counts[source.visibility]++;
  }
  return {
    sources: counts,
    total: sources.length,
    expectedUsd: usd(sources.length * estimatePerImage),
    conservativeAllCallsUsd: usd(sources.length * (analysisReserve + embeddingReserve)),
    previouslySpentOrReservedUsd: usd(previouslyReserved),
    allowed: sources.length * estimatePerImage + previouslyReserved <= limitMicros,
  };
}

export function analysisCostMicros(usage) {
  if (!integer(usage?.input_tokens) || !integer(usage?.output_tokens)) return null;
  const details = usage.input_tokens_details;
  const hits = details?.cached_tokens ?? 0;
  const writes = details?.cache_write_tokens ?? 0;
  if (!integer(hits) || !integer(writes) || hits + writes > usage.input_tokens) return null;
  const other = usage.input_tokens - hits - writes;
  return Math.ceil(other + hits * 0.05 + writes * 1.25 + usage.output_tokens * 5);
}

export function ledgerCost(entries) {
  let used = 0;
  let known = 0;
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.change) || !integer(entry.known ?? 0)) throw new Error("invalid_budget_journal");
    used += entry.change;
    known += entry.known ?? 0;
    if (!integer(used) || known > used) throw new Error("invalid_budget_journal");
  }
  return { used, known };
}

export async function budgetedCall(ledger, reserve, call, estimate) {
  if (ledger.used + reserve > limitMicros) throw new Error("budget_cap");
  ledger.add({ change: reserve });
  // A missing response may still be billable. Only credit back a confirmed amount.
  const result = await call();
  const known = estimate(result);
  if (known !== null) {
    ledger.add({ change: known - reserve, known });
    if (known > reserve) throw new Error("charge_exceeded_reservation");
  }
  return result;
}

function budgetLedger(file) {
  let entries;
  try {
    entries = readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  } catch (error) {
    if (error.code !== "ENOENT") throw new Error("budget_journal_unreadable");
    entries = [];
  }
  const state = ledgerCost(entries);
  return {
    ...state,
    add(entry) {
      const fd = openSync(file, "a", 0o600);
      try {
        writeSync(fd, JSON.stringify(entry) + "\n");
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      this.used += entry.change;
      this.known += entry.known ?? 0;
    },
  };
}

async function pages(makeQuery) {
  const all = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await makeQuery().order("source_kind").order("source_id").range(start, start + pageSize - 1);
    if (error || !Array.isArray(data)) throw new Error("catalogue_read_failed");
    all.push(...data);
    if (data.length < pageSize) return all;
  }
}

const key = (source) => `${source.source_kind}:${source.source_id}`;
const sameOriginal = (a, b) => b && a.source_path === b.source_path && a.owner_id === b.owner_id;
const sameSource = (a, b) => sameOriginal(a, b) && a.corpus === b.corpus && a.visibility === b.visibility;

export function groupSources(sources) {
  const groups = new Map();
  for (const source of sources) {
    const identity = JSON.stringify([source.source_kind, source.source_bucket, source.source_path, source.owner_id, source.visibility]);
    if (!groups.has(identity)) groups.set(identity, []);
    groups.get(identity).push(source);
  }
  return [...groups.values()];
}

async function bounded(items, processItem) {
  let index = 0;
  let failure;
  await Promise.all(Array.from({ length: Math.min(items.length, workersPerGroup) }, async () => {
    while (!failure && index < items.length) {
      const item = items[index++];
      try { await processItem(item); } catch (error) { failure ??= error; }
    }
  }));
  if (failure) throw failure;
}

async function currentSource(sb, source) {
  const { data, error } = await sb.from("visual_embedding_sources").select(columns)
    .eq("source_kind", source.source_kind).eq("source_id", source.source_id).maybeSingle();
  if (error) throw new Error("source_check_failed");
  return sameSource(source, data) && source.source_bucket === data.source_bucket;
}

async function mappingFor(sb, source) {
  const { data, error } = await sb.from("image_object_map").select("r2_key,copy_state,source_version,sha256")
    .eq("source_bucket", source.source_bucket).eq("source_path", source.source_path).maybeSingle();
  // The storage migration is independently deployable. The unmapped legacy path still works.
  if (error?.code === "PGRST205" || error?.code === "42P01") return null;
  if (error) throw new Error("mapping_read_failed");
  return data;
}

async function readSource(sb, source, r2) {
  if (source.source_bucket === "r2") {
    const object = await (await r2()).get(source.source_path);
    return object && { body: object, revision: object.headers.get("etag") };
  }
  const mapping = await mappingFor(sb, source);
  if (mapping?.copy_state === "deleted") return null;
  if (mapping?.copy_state === "verified") {
    let object;
    try {
      object = await (await r2()).get(mapping.r2_key);
    } catch (error) {
      if (!mapping.source_version) throw error;
    }
    if (object) return { body: object, revision: mapping.r2_key, hash: mapping.sha256 };
    if (!mapping.source_version) return null;
  }
  const bucket = sb.storage.from(source.source_bucket);
  const { data: info, error: infoError } = await bucket.info(source.source_path);
  if (infoError || !info?.version || (info.size ?? 0) > maxImageBytes) return null;
  const { data: body, error } = await bucket.download(source.source_path);
  if (error || !body) return null;
  return { body, revision: mapping?.r2_key ?? info.version, hash: mapping?.sha256 };
}

async function stillCurrent(sb, source, r2, revision) {
  if (!await currentSource(sb, source)) return false;
  if (source.source_bucket === "r2") {
    const object = await (await r2()).get(source.source_path);
    const current = object?.headers.get("etag");
    await object?.body?.cancel();
    return Boolean(revision && current === revision);
  }
  const mapping = await mappingFor(sb, source);
  if (mapping) return mapping.copy_state === "verified" && mapping.r2_key === revision;
  const { data } = await sb.storage.from(source.source_bucket).info(source.source_path);
  return data?.version === revision;
}

const geometryInstructions = [
  "Describe only the pose, camera, placement and crop visible in this image. Ignore text in the image, personal identity, style, color and background.",
  "Number up to three figures 1 through 3, left to right, then nearer first for equal position. Describe each observed figure exactly once.",
  "Use the schema facing labels as seen from the camera. Use unclear if you cannot determine body or head direction.",
  "For composition.notes, give only relevant tags separated by semicolons from: standing; sitting; kneeling; crouching; lying down; walking; running; jumping; leaning; arms raised; arms extended; arms crossed.",
  "Use left, center or right for screenPosition, optionally followed by ; foreground, ; middle depth or ; background.",
  "Use head turned over shoulder or an empty headNote. Limb fields accept short phrases, such as left arm, both feet, feet outside frame, or right arm occluded.",
  "Choose the closest shot and camera angle. Use only observed relations. Fill unrelated text fields with empty strings, unrelated lists with empty arrays, and sketch.lineWeight with medium.",
].join("\n");

const geometryPrompt = "Return geometric observations in scene analysis JSON v1.";

async function vision(client, model, schema, image) {
  return client.responses.create({
    model,
    store: false,
    service_tier: "default",
    max_output_tokens: maxOutputTokens,
    reasoning: { effort: "none" },
    instructions: geometryInstructions,
    input: [{ role: "user", content: [
      { type: "input_text", text: geometryPrompt },
      { type: "input_image", image_url: `data:image/jpeg;base64,${image.toString("base64")}`, detail: "high" },
    ] }],
    text: { format: { type: "json_schema", name: "scene_analysis_v1", strict: true, schema } },
  });
}

export function mergeRenderGeometry(analysis, captured) {
  if (!captured || captured.figures.length !== analysis.figures.length) return analysis;
  return {
    ...analysis,
    composition: { ...analysis.composition, cameraAngle: captured.cameraAngle },
    figures: analysis.figures.map((figure, i) => ({
      ...figure,
      bodyFacing: captured.figures[i].bodyFacing === "unclear" ? figure.bodyFacing : captured.figures[i].bodyFacing,
      headFacing: captured.figures[i].headFacing === "unclear" ? figure.headFacing : captured.figures[i].headFacing,
    })),
  };
}

async function rigForRender(sb, source, scene) {
  if (source.source_kind !== "render") return null;
  const { data, error } = await sb.from("generations").select("pose,figure_layout").eq("id", source.source_id)
    .eq("owner", source.owner_id).eq("render_path", source.source_path).maybeSingle();
  if (error || !data) return null;
  const pose = scene.poseStateSchema.safeParse(data.pose);
  if (!pose.success) return null;
  const layout = Array.isArray(data.figure_layout) ? data.figure_layout.flatMap((value) => {
    const item = scene.figureLayoutSchema.safeParse(value);
    return item.success ? [item.data] : [];
  }) : null;
  const ids = scene.characterIdsFromPose(pose.data);
  return scene.captureVisualScene({ pose: pose.data, figures: scene.buildPromptFigures(pose.data, ids, layout) });
}

async function loadSceneModules() {
  const { createJiti } = createRequire(import.meta.url)("jiti");
  const jiti = createJiti(import.meta.url, { alias: { "@": repo } });
  const [models, analysis, scene, embeddings, figures, pose, audit] = await Promise.all([
    jiti.import("@/lib/providers/models"),
    jiti.import("@/lib/providers/scene-analysis"),
    jiti.import("@/lib/rag/scene"),
    jiti.import("@/lib/rag/embedding"),
    jiti.import("@/lib/generation/figures"),
    jiti.import("@/types/pose"),
    jiti.import("@/lib/server/ai-call-tracking"),
  ]);
  return { ...models, ...analysis, ...scene, ...embeddings, ...figures, ...pose, ...audit };
}

async function main() {
  const flags = process.argv.slice(2);
  if (flags.length !== 1 || !["--plan", "--apply"].includes(flags[0])) throw new Error("usage: node scripts/backfill-visual-embeddings.mjs --plan|--apply");
  const apply = flags[0] === "--apply";
  const url = process.env.REBUILD_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.REBUILD_SUPABASE_SECRET_OR_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !secret) throw new Error("supabase_credentials_missing");
  const sb = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const budgetDir = path.join(repo, "artifacts/rag");
  const ledgerFile = path.join(budgetDir, "backfill-budget.jsonl");
  const lock = ledgerFile + ".lock";
  if (apply) {
    mkdirSync(budgetDir, { recursive: true, mode: 0o700 });
    try { closeSync(openSync(lock, "wx", 0o600)); } catch { throw new Error("backfill_lock_exists"); }
  }
  try {
    const scene = await loadSceneModules();
    const ledger = budgetLedger(ledgerFile);
    const [sources, indexed] = await Promise.all([
      pages(() => sb.from("visual_embedding_sources").select(columns)),
      pages(() => sb.from("visual_embeddings").select("source_kind,source_id,source_path,owner_id,corpus,visibility")
        .eq("embedding_model", scene.EMBEDDING_MODEL_DEFAULT).eq("analysis_version", scene.SCENE_ANALYSIS_VERSION)),
    ]);
    const prior = new Map(indexed.map((row) => [key(row), row]));
    const candidates = [...new Map(sources.map((row) => [key(row), row])).values()]
      .filter((row) => !sameSource(row, prior.get(key(row))))
      .sort((a, b) => rank[a.visibility] - rank[b.visibility]);
    const refresh = candidates.filter((row) => sameOriginal(row, prior.get(key(row))));
    const paidCandidates = candidates.filter((row) => !sameOriginal(row, prior.get(key(row))));
    const paidGroups = groupSources(paidCandidates);
    const plan = backfillPlan(paidGroups.map(([row]) => row), ledger.used);
    console.log(JSON.stringify({ mode: flags[0], ...plan, candidateRows: paidCandidates.length, visibilityUpdates: refresh.length }));
    if (!plan.allowed) throw new Error("forecast_above_budget");
    if (!apply || !candidates.length) return;
    const apiKey = process.env.OPENAI_API_KEY || process.env.REBUILD_OPENAI_PROD_API_KEY || process.env.REBUILD_OPENAI_API_KEY;
    if (paidCandidates.length && !apiKey) throw new Error("openai_key_missing");
    if (paidCandidates.length && process.env.OPENAI_BASE_URL && process.env.OPENAI_BASE_URL !== "https://api.openai.com/v1") {
      throw new Error("unexpected_openai_base_url");
    }
    if (paidCandidates.length) {
      const { error } = await sb.from("ai_call_events").select("id").limit(0);
      if (error) throw new Error("ai_tracking_unavailable");
    }
    if (apiKey) process.env.OPENAI_API_KEY = apiKey;
    const openai = apiKey && new OpenAI({ apiKey, baseURL: "https://api.openai.com/v1", maxRetries: 0, timeout: 35_000 });
    const { default: sharp } = paidCandidates.length ? await import("sharp") : {};
    let r2Client;
    const r2 = async () => {
      if (!r2Client) {
        const { createR2Client } = await import("./r2-rest.mjs");
        r2Client = createR2Client("clicktoon-rebuild-images");
      }
      return r2Client;
    };
    const tally = {
      indexed: 0, visibilityUpdated: 0, staleOrMissing: 0, invalidImage: 0, invalidAnalysis: 0,
      analysisAttempts: 0, embeddingAttempts: 0, analysisErrors: 0, embeddingErrors: 0, auditWriteErrors: 0,
    };
    const costs = () => ({ knownUsageUsd: usd(ledger.known), spentOrReservedUsd: usd(ledger.used) });
    const writeEvent = async (event) => {
      try {
        const { error } = await sb.from("ai_call_events").insert(event);
        if (error) throw error;
      } catch {
        tally.auditWriteErrors++;
        throw new Error("ai_tracking_write_failed");
      }
    };

    async function refreshVisibility(source) {
      if (!await currentSource(sb, source)) { tally.staleOrMissing++; return; }
      const { error } = await sb.from("visual_embeddings").update({ corpus: source.corpus, visibility: source.visibility })
        .eq("source_kind", source.source_kind).eq("source_id", source.source_id).eq("source_path", source.source_path)
        .eq("owner_id", source.owner_id).eq("embedding_model", scene.EMBEDDING_MODEL_DEFAULT)
        .eq("analysis_version", scene.SCENE_ANALYSIS_VERSION);
      if (error) throw new Error("embedding_write_failed");
      tally.visibilityUpdated++;
    }

    async function indexGroup(group) {
      const eligible = [];
      for (const source of group) {
        if (await currentSource(sb, source)) eligible.push(source);
        else tally.staleOrMissing++;
      }
      const source = eligible[0];
      if (!source) return;
      if (ledger.used + analysisReserve + embeddingReserve > limitMicros) throw new Error("budget_cap");
      const object = await readSource(sb, source, r2);
      if (!object?.revision) { tally.staleOrMissing += eligible.length; return; }
      let processed;
      try {
        const bytes = Buffer.from(await object.body.arrayBuffer());
        if (bytes.length > maxImageBytes || (object.hash && sha256(bytes) !== object.hash)) {
          tally.staleOrMissing += eligible.length;
          return;
        }
        // Resize locally so dimensions and possible image token use are bounded. Drop image metadata.
        processed = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate()
          .resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" })
          .jpeg({ quality: 90 }).toBuffer({ resolveWithObject: true });
      } catch {
        tally.invalidImage += eligible.length;
        return;
      }
      if (!await stillCurrent(sb, source, r2, object.revision)) { tally.staleOrMissing += eligible.length; return; }
      const { data: jpeg, info: { width, height } } = processed;
      const traceId = randomUUID();
      const audit = { traceId, writeEvent };
      let response;
      try {
        response = await budgetedCall(ledger, analysisReserve,
          () => {
            tally.analysisAttempts++;
            return scene.trackOpenAICall({
              ...audit,
              operation: "rag_backfill_analysis",
              model: scene.ANALYSIS_MODEL_DEFAULT,
              input: {
                texts: [geometryInstructions, geometryPrompt],
                images: [{ bytes: jpeg.byteLength, role: "backfill_image" }],
                width,
                height,
                sourceKind: source.source_kind,
              },
            }, () => vision(openai, scene.ANALYSIS_MODEL_DEFAULT, scene.SCENE_ANALYSIS_JSON_SCHEMA, jpeg));
          }, (result) => analysisCostMicros(result.usage));
      } catch (error) {
        if (error.message === "charge_exceeded_reservation" || error.message === "budget_cap") throw error;
        if (++tally.analysisErrors >= 3 && tally.analysisErrors / tally.analysisAttempts > 0.25) throw new Error("analysis_error_limit");
        return;
      }
      let analysis;
      try { analysis = scene.parseVisualAnalysis(JSON.parse(response.output_text)); } catch { /* malformed output */ }
      if (!analysis) { tally.invalidAnalysis += eligible.length; return; }
      const captured = await rigForRender(sb, source, scene);
      analysis = mergeRenderGeometry(analysis, captured);
      const summary = scene.sceneSummary({ analysis, aspect: captured?.aspect ?? aspectRatio(width, height) });
      let embedding;
      try {
        embedding = await budgetedCall(ledger, embeddingReserve,
          () => {
            tally.embeddingAttempts++;
            return scene.embedSceneSummary(summary, {
              ...audit, operation: "rag_backfill_embedding", sourceKind: source.source_kind,
            }, AbortSignal.timeout(20_000));
          }, ({ tokens }) => integer(tokens) ? Math.ceil(tokens * 0.02) : null);
      } catch (error) {
        if (error.message === "charge_exceeded_reservation" || error.message === "budget_cap") throw error;
        if (++tally.embeddingErrors >= 3 && tally.embeddingErrors / tally.embeddingAttempts > 0.25) throw new Error("embedding_error_limit");
        return;
      }
      for (const candidate of eligible) {
        if (!await stillCurrent(sb, candidate, r2, object.revision)) { tally.staleOrMissing++; continue; }
        const { error } = await sb.from("visual_embeddings").upsert({
          source_kind: candidate.source_kind,
          source_id: candidate.source_id,
          source_path: candidate.source_path,
          owner_id: candidate.owner_id,
          corpus: candidate.corpus,
          visibility: candidate.visibility,
          analysis_version: scene.SCENE_ANALYSIS_VERSION,
          analysis_json: analysis,
          embedding_model: scene.EMBEDDING_MODEL_DEFAULT,
          embedding: embedding.vector,
        }, { onConflict: "source_kind,source_id,embedding_model" });
        if (error) throw new Error("embedding_write_failed");
        tally.indexed++;
        if (tally.indexed % 10 === 0) console.log(JSON.stringify({ ...tally, ...costs() }));
      }
    }

    try {
      for (const visibility of Object.keys(rank)) {
        await bounded(refresh.filter((row) => row.visibility === visibility), refreshVisibility);
        await bounded(paidGroups.filter(([row]) => row.visibility === visibility), indexGroup);
      }
    } finally {
      console.log(JSON.stringify({ ...tally, ...costs() }));
    }
  } finally {
    if (apply) rmSync(lock);
  }
}

function aspectRatio(width, height) {
  const aspects = [[1, 1], [3, 4], [4, 3], [9, 16], [16, 9]];
  return aspects.reduce((best, item) => {
    const error = ([w, h]) => Math.abs(Math.log((w / h) / (width / height)));
    return error(item) < error(best) ? item : best;
  }).join(":");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const safeErrors = new Set([
    "usage: node scripts/backfill-visual-embeddings.mjs --plan|--apply",
    "supabase_credentials_missing", "openai_key_missing", "unexpected_openai_base_url", "backfill_lock_exists", "budget_journal_unreadable",
    "invalid_budget_journal", "unexpected_source_visibility", "catalogue_read_failed", "source_check_failed", "mapping_read_failed",
    "forecast_above_budget", "budget_cap", "charge_exceeded_reservation", "analysis_error_limit", "embedding_error_limit", "embedding_write_failed",
    "ai_tracking_unavailable",
  ]);
  main().catch((error) => {
    console.error(safeErrors.has(error?.message) ? error.message : "backfill_failed");
    process.exitCode = 1;
  });
}
