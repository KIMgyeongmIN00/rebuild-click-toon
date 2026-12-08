// Server only. Settings and dispatch of automatic visual indexing (0019 visual_index_jobs).
//
// RAG_AUTO_INDEX="true" is the only switch that allows paid indexing calls. It is independent of
// the retrieval flags (PRE_ANALYSIS_RAG, GENERATION_RAG). While it is off, the DB still records
// one pending job per finished pose result; nothing publishes or claims them, and they resume in
// creation order once it is turned on (bounded by the daily cap).
import type { SupabaseClient } from "@supabase/supabase-js";
import { EMBEDDING_MODEL_DEFAULT } from "@/lib/providers/models";
import { SCENE_ANALYSIS_VERSION } from "@/lib/providers/scene-analysis";
import { logFailure } from "@/lib/server/log";

export type AutoIndexConfig = {
  enabled: boolean;
  /** Claims per Asia/Seoul day. Each claim allows at most one analysis and one embedding call. */
  dailyLimit: number;
  /** Jobs holding a live lease at once. */
  concurrency: number;
  /** Claims per job, including reclaims after an expired lease. */
  maxAttempts: number;
};

export const INDEX_LEASE_SECONDS = 300;
/** A published job that was never claimed is published again after this. */
export const INDEX_REPUBLISH_SECONDS = 900;
const RECONCILE_LIMIT = 200;

export function bounded(value: string | undefined, fallback: number, min: number, max: number): number {
  const n = value?.trim() ? Number(value) : NaN;
  return Number.isSafeInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function autoIndexConfig(env: Record<string, string | undefined> = process.env): AutoIndexConfig {
  return {
    enabled: env.RAG_AUTO_INDEX === "true",
    dailyLimit: bounded(env.RAG_AUTO_INDEX_DAILY_LIMIT, 50, 0, 1000),
    concurrency: bounded(env.RAG_AUTO_INDEX_CONCURRENCY, 1, 1, 2),
    maxAttempts: bounded(env.RAG_AUTO_INDEX_MAX_ATTEMPTS, 3, 1, 5),
  };
}

/** Wait before the next attempt: 10 min, 20 min, 40 min… at most 6 hours. */
export function retryDelaySeconds(attempt: number): number {
  return Math.min(600 * 2 ** Math.max(0, attempt - 1), 21_600);
}

/** The migration is applied separately from the deploy. Missing objects mean "not yet", not an outage. */
export function isMissingDbObject(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "PGRST202" || code === "PGRST205" || code === "42883" || code === "42P01";
}

type DispatchDeps = {
  sb: SupabaseClient;
  publish: (jobId: string, stamp: number) => Promise<void>;
  config?: AutoIndexConfig;
};
export type DispatchResult =
  | { skipped: "disabled" | "not_migrated" }
  | { published: number; publishFailed: number; reconciled: number | null };

/**
 * Called by the signed reaper every 10 minutes and after each finished index job. Refreshes the
 * visibility of result vectors, then publishes due jobs up to the free concurrency slots.
 * A failed publish leaves the job marked published; it becomes due again after
 * INDEX_REPUBLISH_SECONDS. Never throws.
 */
export async function dispatchVisualIndexJobs({ sb, publish, config = autoIndexConfig() }: DispatchDeps): Promise<DispatchResult> {
  if (!config.enabled) return { skipped: "disabled" };
  let reconciled: number | null = null;
  try {
    const { data, error } = await sb.rpc("reconcile_visual_result_embeddings", {
      p_model: EMBEDDING_MODEL_DEFAULT, p_version: SCENE_ANALYSIS_VERSION, p_limit: RECONCILE_LIMIT,
    });
    if (error) throw error;
    reconciled = typeof data === "number" ? data : null;
  } catch (error) {
    if (isMissingDbObject(error)) return { skipped: "not_migrated" };
    logFailure("visual index reconcile failed", error);
  }
  let rows: { job_id: string; dispatch_stamp: number }[];
  try {
    const { data, error } = await sb.rpc("take_visual_index_dispatch", {
      p_concurrency: config.concurrency, p_daily_limit: config.dailyLimit, p_republish_seconds: INDEX_REPUBLISH_SECONDS,
    });
    if (error) throw error;
    rows = Array.isArray(data) ? data : [];
  } catch (error) {
    if (isMissingDbObject(error)) return { skipped: "not_migrated" };
    logFailure("visual index dispatch failed", error);
    return { published: 0, publishFailed: 0, reconciled };
  }
  let published = 0;
  let publishFailed = 0;
  for (const row of rows) {
    try {
      await publish(row.job_id, row.dispatch_stamp);
      published++;
    } catch (error) {
      publishFailed++;
      logFailure("visual index publish failed", error, { jobId: row.job_id });
    }
  }
  if (rows.length || reconciled) console.info("[visual index dispatch]", { published, publishFailed, reconciled });
  return { published, publishFailed, reconciled };
}
