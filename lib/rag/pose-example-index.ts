// Server only. Accumulating photo-pose examples from finished works (0020 pose_example_jobs).
//
// The same done transition that records the 0019 image index job records one pose example job.
// The two are separate rows with their own claim, attempts and daily cap: the image stage (vision
// analysis + embedding of the picture's description) and this stage (embedding of the pose that
// was actually used) succeed and retry independently, so a failure in one never repeats the other's
// paid call. Both run only while RAG_AUTO_INDEX="true".
//
// Order: claim a lease → check the generation → read the stored figures' rig poses (no image, no
// vision call) → drop unreadable, non-finite, unknown-rig, untouched rest and near-duplicate poses
// without a paid call → one embedding per remaining figure → store under the lease after the DB
// re-checks the work. Nothing here touches the generation row, credits or refunds.
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { EMBEDDING_MODEL_DEFAULT } from "@/lib/providers/models";
import { logFailure } from "@/lib/server/log";
import { poseStateSchema } from "@/types/pose";
import { embedSceneSummary } from "./embedding";
import { INDEX_LEASE_SECONDS, INDEX_REPUBLISH_SECONDS, bounded, isMissingDbObject, retryDelaySeconds } from "./index-queue";
import {
  POSE_EXAMPLE_CONTRACT, POSE_EXAMPLE_RIG_VERSION, POSE_SUMMARY_VERSION, isRestPose, parseExamplePose,
  poseSignature, poseSummary, poseTraits, semanticPoseOfRig,
} from "./pose-example-summary";

export type PoseExampleIndexConfig = { enabled: boolean; dailyLimit: number; concurrency: number; maxAttempts: number };

/** Embeddings only (about $0.000002 a figure), so the daily cap is higher than the image stage's. */
export function poseExampleIndexConfig(env: Record<string, string | undefined> = process.env): PoseExampleIndexConfig {
  return {
    enabled: env.RAG_AUTO_INDEX === "true",
    dailyLimit: bounded(env.RAG_AUTO_INDEX_POSE_DAILY_LIMIT, 200, 0, 5000),
    concurrency: bounded(env.RAG_AUTO_INDEX_CONCURRENCY, 1, 1, 2),
    maxAttempts: bounded(env.RAG_AUTO_INDEX_MAX_ATTEMPTS, 3, 1, 5),
  };
}

export type FigureExample = { figureIndex: number; summary: string; signature: string; pose: ReturnType<typeof semanticPoseOfRig> };
export type FigureSkip = "unknown_rig" | "rest_pose" | "non_finite" | "duplicate";

/** One example per figure of a stored scene (generations.pose), or the reason a figure is left out. */
export function poseExamplesOfScene(stored: unknown): { examples: FigureExample[]; skipped: FigureSkip[] } | null {
  const parsed = poseStateSchema.safeParse(stored);
  if (!parsed.success) return null;
  const examples: FigureExample[] = [];
  const skipped: FigureSkip[] = [];
  parsed.data.figures.slice(0, 3).forEach((figure, figureIndex) => {
    const rig = figure.ultimateRigPose;
    if (!rig || rig.rigVersion !== POSE_EXAMPLE_RIG_VERSION) { skipped.push("unknown_rig"); return; }
    if (isRestPose(rig)) { skipped.push("rest_pose"); return; }
    const semantic = semanticPoseOfRig(rig);
    const pose = parseExamplePose(semantic);
    const traits = pose && poseTraits(pose);
    if (!pose || !traits) { skipped.push("non_finite"); return; }
    const signature = poseSignature(pose);
    if (examples.some((example) => example.signature === signature)) { skipped.push("duplicate"); return; }
    examples.push({ figureIndex, summary: poseSummary(traits), signature, pose });
  });
  return { examples, skipped };
}

type ClaimOutcome = "claimed" | "missing" | "finished" | "busy" | "not_due" | "exhausted" | "concurrency" | "daily_cap";
export type PoseExampleOutcome =
  | { outcome: Exclude<ClaimOutcome, "claimed"> | "not_migrated" }
  | { outcome: "indexed"; stored: number; duplicates: number }
  | { outcome: "stale" | "lease_lost" }
  | { outcome: "retry" | "skipped" | "failed"; reason: string };

export type PoseExampleJobDeps = { sb: SupabaseClient; config?: PoseExampleIndexConfig; embed?: typeof embedSceneSummary };
const EMBEDDING_TIMEOUT_MS = 20_000;

export async function processPoseExampleJob(jobId: string, deps: PoseExampleJobDeps): Promise<PoseExampleOutcome> {
  const { sb, config = poseExampleIndexConfig(), embed = embedSceneSummary } = deps;
  const claimed = await sb.rpc("claim_pose_example_job", {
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
  const finish = async (outcome: "retry" | "skipped" | "failed", reason: string): Promise<PoseExampleOutcome> => {
    const { error } = await sb.rpc("finish_pose_example_job", {
      p_job: jobId, p_lease: lease, p_outcome: outcome, p_reason: reason,
      p_retry_seconds: retryDelaySeconds(attempt), p_max_attempts: config.maxAttempts,
    });
    if (error) logFailure("pose example finish failed", error, { jobId, outcome, reason });
    return { outcome, reason };
  };

  try {
    const { data: job, error: jobError } = await sb.from("pose_example_jobs")
      .select("summary_version,embedding_model").eq("id", jobId).maybeSingle();
    if (jobError) return finish("retry", "db_error");
    if (!job || job.summary_version !== POSE_SUMMARY_VERSION || job.embedding_model !== EMBEDDING_MODEL_DEFAULT) {
      return finish("skipped", "contract_mismatch");
    }
    const { data: generation, error: generationError } = await sb.from("generations")
      .select("id,owner,kind,status,model,result_path,pose").eq("id", generationId).maybeSingle();
    if (generationError) return finish("retry", "db_error");
    if (!generation || generation.status !== "done" || generation.kind !== "pose" || generation.model === "demo" || !generation.result_path) {
      return finish("skipped", "not_eligible");
    }
    const owner = generation.owner as string;
    const scene = poseExamplesOfScene(generation.pose);
    if (!scene) return finish("skipped", "unreadable_pose");
    if (!scene.examples.length) return finish("skipped", scene.skipped.includes("unknown_rig") ? "unknown_rig" : "no_usable_pose");

    // Near-duplicates of a seed or of the owner's other examples, and figures this work already
    // stored, need no paid call. The store re-checks under the lease.
    const { data: known, error: knownError } = await sb.from("pose_examples")
      .select("source_kind,generation_id,figure_index,owner_id,pose_signature")
      .in("pose_signature", scene.examples.map((example) => example.signature))
      .eq("summary_version", POSE_SUMMARY_VERSION).eq("embedding_model", EMBEDDING_MODEL_DEFAULT).eq("enabled", true);
    if (knownError) return finish("retry", "db_error");
    const rows = (Array.isArray(known) ? known : []) as { source_kind: string; generation_id: string | null; figure_index: number | null; owner_id: string | null; pose_signature: string }[];
    const pending = scene.examples.filter((example) => !rows.some((row) =>
      row.pose_signature === example.signature && (
        row.source_kind === "seed" ||
        (row.owner_id === owner && (row.generation_id !== generationId || row.figure_index === example.figureIndex)))));
    if (!pending.length) {
      const already = rows.some((row) => row.generation_id === generationId);
      return finish("skipped", already ? "already_indexed" : "duplicate");
    }

    // Same policy as the image stage: no paid call unless the audit ledger is reachable.
    const { error: auditError } = await sb.from("ai_call_events").select("id").limit(0);
    if (auditError) return finish("retry", "audit_unavailable");
    if (!process.env.OPENAI_API_KEY && embed === embedSceneSummary) return finish("retry", "provider_unconfigured");

    const traceId = randomUUID();
    const items = [];
    for (const example of pending) {
      try {
        const { vector } = await embed(example.summary, {
          operation: "pose_example_index_embedding", generationId, traceId, sourceKind: "pose_example",
        }, AbortSignal.timeout(EMBEDDING_TIMEOUT_MS));
        items.push({ figure_index: example.figureIndex, summary: example.summary, signature: example.signature, pose: example.pose, embedding: JSON.stringify(vector) });
      } catch {
        return finish("retry", "embedding_error");
      }
    }

    const { data: stored, error: storeError } = await sb.rpc("store_pose_examples", {
      p_job: jobId, p_lease: lease, p_owner: owner, p_summary_version: POSE_SUMMARY_VERSION,
      p_rig_version: POSE_EXAMPLE_RIG_VERSION, p_contract: POSE_EXAMPLE_CONTRACT, p_model: EMBEDDING_MODEL_DEFAULT,
      p_examples: items,
    }).maybeSingle();
    if (storeError) return finish("retry", "store_error");
    const result = stored as { store_outcome?: string; stored?: number; duplicates?: number } | null;
    if (result?.store_outcome === "stored") return { outcome: "indexed", stored: result.stored ?? 0, duplicates: result.duplicates ?? 0 };
    if (result?.store_outcome === "stale") return { outcome: "stale" };
    return { outcome: "lease_lost" };
  } catch (error) {
    logFailure("pose example job failed", error, { jobId });
    return finish("retry", "unexpected_error");
  }
}

type DispatchDeps = { sb: SupabaseClient; publish: (jobId: string, stamp: number) => Promise<void>; config?: PoseExampleIndexConfig };
export type PoseDispatchResult = { skipped: "disabled" | "not_migrated" } | { published: number; publishFailed: number };

/** Called by the signed reaper and after each finished pose example job. Never throws. */
export async function dispatchPoseExampleJobs({ sb, publish, config = poseExampleIndexConfig() }: DispatchDeps): Promise<PoseDispatchResult> {
  if (!config.enabled) return { skipped: "disabled" };
  let rows: { job_id: string; dispatch_stamp: number }[];
  try {
    const { data, error } = await sb.rpc("take_pose_example_dispatch", {
      p_concurrency: config.concurrency, p_daily_limit: config.dailyLimit, p_republish_seconds: INDEX_REPUBLISH_SECONDS,
    });
    if (error) throw error;
    rows = Array.isArray(data) ? data : [];
  } catch (error) {
    if (isMissingDbObject(error)) return { skipped: "not_migrated" };
    logFailure("pose example dispatch failed", error);
    return { published: 0, publishFailed: 0 };
  }
  let published = 0;
  let publishFailed = 0;
  for (const row of rows) {
    try {
      await publish(row.job_id, row.dispatch_stamp);
      published++;
    } catch (error) {
      publishFailed++;
      logFailure("pose example publish failed", error, { jobId: row.job_id });
    }
  }
  if (rows.length) console.info("[pose example dispatch]", { published, publishFailed });
  return { published, publishFailed };
}
