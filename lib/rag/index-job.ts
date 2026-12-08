// Server only. One automatic visual index job: the result image of one finished pose generation.
//
// The QStash message carries only the job id. Owner, path, visibility and the image come from
// the DB and R2 here. Order: claim a lease → check the generation and its current source →
// skip if already indexed → check the audit table → read and clean the image → analysis →
// summary → embedding → store under the lease after the DB re-checks source, revision and owner.
// Nothing here touches the generation row, credits or refunds. Failures end as a retry with
// backoff, a skip or a permanent failure on the job row only.
import { randomUUID } from "node:crypto";
import OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ANALYSIS_MODEL_DEFAULT, EMBEDDING_MODEL_DEFAULT } from "@/lib/providers/models";
import { SCENE_ANALYSIS_JSON_SCHEMA, SCENE_ANALYSIS_VERSION } from "@/lib/providers/scene-analysis";
import { trackOpenAICall } from "@/lib/server/ai-call-tracking";
import { logFailure } from "@/lib/server/log";
import { readImageRevision } from "@/lib/storage/images";
import { embedSceneSummary } from "./embedding";
import { GEOMETRY_INSTRUCTIONS, GEOMETRY_PROMPT, aspectRatioOf, geometryAnalysisRequest } from "./geometry-analysis";
import { MAX_INDEX_IMAGE_BYTES, prepareIndexImage } from "./index-image";
import { INDEX_LEASE_SECONDS, autoIndexConfig, isMissingDbObject, retryDelaySeconds, type AutoIndexConfig } from "./index-queue";
import { parseVisualAnalysis, sceneSummary } from "./scene";

const RESULT_BUCKET = "results";
const ANALYSIS_TIMEOUT_MS = 35_000;
const EMBEDDING_TIMEOUT_MS = 20_000;

type ClaimOutcome = "claimed" | "missing" | "finished" | "busy" | "not_due" | "exhausted" | "concurrency" | "daily_cap";
export type IndexOutcome =
  | { outcome: Exclude<ClaimOutcome, "claimed"> | "not_migrated" }
  | { outcome: "indexed" | "stale" | "lease_lost" }
  | { outcome: "retry" | "skipped" | "failed"; reason: string };

type AnalysisResponse = { output_text?: string };
export type IndexJobDeps = {
  sb: SupabaseClient;
  config?: AutoIndexConfig;
  readImage?: typeof readImageRevision;
  analyze?: (body: ReturnType<typeof geometryAnalysisRequest>, signal: AbortSignal) => Promise<AnalysisResponse>;
  embed?: typeof embedSceneSummary;
};

const sha256Hex = async (bytes: Uint8Array) => Array.from(
  new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes))),
  (byte) => byte.toString(16).padStart(2, "0"),
).join("");

function defaultAnalyze(body: ReturnType<typeof geometryAnalysisRequest>, signal: AbortSignal): Promise<AnalysisResponse> {
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0, timeout: ANALYSIS_TIMEOUT_MS });
  return client.responses.create(body, { signal }) as Promise<AnalysisResponse>;
}

export async function processVisualIndexJob(jobId: string, deps: IndexJobDeps): Promise<IndexOutcome> {
  const { sb, config = autoIndexConfig(), readImage = readImageRevision, analyze = defaultAnalyze, embed = embedSceneSummary } = deps;

  const claimed = await sb.rpc("claim_visual_index_job", {
    p_job: jobId, p_lease_seconds: INDEX_LEASE_SECONDS, p_max_attempts: config.maxAttempts,
    p_daily_limit: config.dailyLimit, p_concurrency: config.concurrency,
  }).maybeSingle();
  if (claimed.error) {
    if (isMissingDbObject(claimed.error)) return { outcome: "not_migrated" };
    throw claimed.error;
  }
  const claim = claimed.data as { claim_outcome: ClaimOutcome; claim_lease: string | null; claim_generation: string | null; claim_attempt: number | null } | null;
  if (!claim || claim.claim_outcome !== "claimed" || !claim.claim_lease || !claim.claim_generation) {
    return { outcome: claim && claim.claim_outcome !== "claimed" ? claim.claim_outcome : "missing" };
  }
  const lease = claim.claim_lease;
  const generationId = claim.claim_generation;
  const attempt = claim.claim_attempt ?? 1;

  // The lease expires on its own if this write fails, and the job is reclaimed later.
  const finish = async (outcome: "retry" | "skipped" | "failed", reason: string): Promise<IndexOutcome> => {
    const { error } = await sb.rpc("finish_visual_index_job", {
      p_job: jobId, p_lease: lease, p_outcome: outcome, p_reason: reason,
      p_retry_seconds: retryDelaySeconds(attempt), p_max_attempts: config.maxAttempts,
    });
    if (error) logFailure("visual index finish failed", error, { jobId, outcome, reason });
    return { outcome, reason };
  };

  try {
    const { data: job, error: jobError } = await sb.from("visual_index_jobs")
      .select("analysis_version,embedding_model").eq("id", jobId).maybeSingle();
    if (jobError) return finish("retry", "db_error");
    if (!job || job.analysis_version !== SCENE_ANALYSIS_VERSION || job.embedding_model !== EMBEDDING_MODEL_DEFAULT) {
      return finish("skipped", "contract_mismatch");
    }

    const { data: generation, error: generationError } = await sb.from("generations")
      .select("id,owner,kind,status,model,result_path").eq("id", generationId).maybeSingle();
    if (generationError) return finish("retry", "db_error");
    if (!generation || generation.status !== "done" || generation.kind !== "pose" || generation.model === "demo" || !generation.result_path) {
      return finish("skipped", "not_eligible");
    }
    const path = generation.result_path as string;
    const owner = generation.owner as string;

    const { data: source, error: sourceError } = await sb.from("visual_embedding_sources")
      .select("source_path,owner_id").eq("source_kind", "result").eq("source_id", generationId).maybeSingle();
    if (sourceError) return finish("retry", "db_error");
    if (!source || source.source_path !== path || source.owner_id !== owner) return finish("skipped", "source_unavailable");

    // Same file already indexed under this contract (e.g. by the backfill): no paid call.
    // A visibility difference is fixed by the reconcile step of the dispatcher.
    const { data: existing, error: existingError } = await sb.from("visual_embeddings")
      .select("source_path,owner_id,analysis_version").eq("source_kind", "result").eq("source_id", generationId)
      .eq("embedding_model", EMBEDDING_MODEL_DEFAULT).maybeSingle();
    if (existingError) return finish("retry", "db_error");
    if (existing && existing.source_path === path && existing.owner_id === owner && existing.analysis_version >= SCENE_ANALYSIS_VERSION) {
      return finish("skipped", "already_indexed");
    }

    // Same policy as the backfill: no paid call unless the audit ledger is reachable.
    const { error: auditError } = await sb.from("ai_call_events").select("id").limit(0);
    if (auditError) return finish("retry", "audit_unavailable");
    if (!process.env.OPENAI_API_KEY && analyze === defaultAnalyze) return finish("retry", "provider_unconfigured");

    let stored;
    try {
      stored = await readImage(RESULT_BUCKET, path, MAX_INDEX_IMAGE_BYTES);
    } catch {
      return finish("retry", "storage_error");
    }
    if (!stored) return finish("skipped", "source_unavailable");
    if (stored.sha256 && await sha256Hex(stored.bytes) !== stored.sha256) return finish("skipped", "source_changed");
    const image = prepareIndexImage(stored.bytes);
    if (!image) return finish("failed", "invalid_image");

    const traceId = randomUUID();
    let response: AnalysisResponse;
    try {
      response = await trackOpenAICall({
        operation: "rag_index_analysis", generationId, traceId, model: ANALYSIS_MODEL_DEFAULT,
        input: {
          texts: [GEOMETRY_INSTRUCTIONS, GEOMETRY_PROMPT],
          images: [{ bytes: image.bytes.byteLength, role: "index_image" }],
          width: image.width, height: image.height, sourceKind: "result",
        },
      }, () => analyze(geometryAnalysisRequest({
        model: ANALYSIS_MODEL_DEFAULT, schema: SCENE_ANALYSIS_JSON_SCHEMA,
        image: { mime: image.mime, base64: Buffer.from(image.bytes).toString("base64") },
      }), AbortSignal.timeout(ANALYSIS_TIMEOUT_MS)));
    } catch {
      return finish("retry", "analysis_error");
    }
    let analysis;
    try { analysis = parseVisualAnalysis(JSON.parse(response.output_text ?? "")); } catch { /* malformed output */ }
    if (!analysis) return finish("retry", "invalid_analysis");
    const summary = sceneSummary({ analysis, aspect: aspectRatioOf(image.width, image.height) });

    let embedding;
    try {
      embedding = await embed(summary, { operation: "rag_index_embedding", generationId, traceId, sourceKind: "result" },
        AbortSignal.timeout(EMBEDDING_TIMEOUT_MS));
    } catch {
      return finish("retry", "embedding_error");
    }

    const { data: result, error: storeError } = await sb.rpc("store_visual_index_result", {
      p_job: jobId, p_lease: lease, p_source_path: path, p_owner: owner, p_revision: stored.revision,
      p_analysis_version: SCENE_ANALYSIS_VERSION, p_analysis: analysis, p_model: EMBEDDING_MODEL_DEFAULT,
      p_embedding: JSON.stringify(embedding.vector),
    });
    if (storeError) return finish("retry", "store_error");
    if (result === "stored") return { outcome: "indexed" };
    if (result === "stale") return { outcome: "stale" };
    return { outcome: "lease_lost" };
  } catch (error) {
    logFailure("visual index job failed", error, { jobId });
    return finish("retry", "unexpected_error");
  }
}
