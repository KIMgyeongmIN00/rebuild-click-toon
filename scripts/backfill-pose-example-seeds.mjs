// Seed photo-pose example vectors (0020 pose_examples, source_kind = 'seed').
//   node scripts/backfill-pose-example-seeds.mjs --plan    reads only: what would be embedded, disabled, and the cost
//   node scripts/backfill-pose-example-seeds.mjs --apply   embeds new or changed seeds, stores them, disables removed ones
// --apply is a paid call (text embeddings only, about 50 short texts) and a production write: run it
// only with the user's approval. Each embedding is recorded in ai_call_events with one trace ID.
// Seeds come from lib/pose/pose-example-seeds.ts; the text is the same deterministic summary the
// photo query uses (lib/rag/pose-example-summary.ts).
import { randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
// $0.02 per million tokens; a seed text is about 60 tokens. The cap stops a runaway list.
const RATE_PER_TOKEN_USD = 0.02 / 1e6;
const CAP_USD = 0.05;
const MAX_SEEDS = 500;

/** Rows to store, from the seed list and the shared vocabulary. */
export function seedRows(seeds, summary) {
  return seeds.map((seed) => {
    const traits = summary.poseTraits(seed.pose);
    if (!traits) throw new Error("seed_pose_invalid");
    return { key: seed.key, summary: summary.poseSummary(traits), signature: summary.poseSignature(seed.pose), pose: seed.pose };
  });
}

/** What --apply would do against the stored seeds of the same summary version and model. */
export function seedPlan(rows, existing) {
  if (rows.length > MAX_SEEDS || new Set(rows.map((row) => row.key)).size !== rows.length) throw new Error("seed_list_invalid");
  const stored = new Map(existing.map((row) => [row.seed_key, row]));
  const embed = rows.filter((row) => {
    const prior = stored.get(row.key);
    return !prior || !prior.enabled || prior.pose_signature !== row.signature || prior.summary !== row.summary;
  });
  const keys = new Set(rows.map((row) => row.key));
  const disable = existing.filter((row) => row.enabled && !keys.has(row.seed_key)).map((row) => row.seed_key);
  // About four characters a token, rounded up per text, plus a margin.
  const tokens = embed.reduce((sum, row) => sum + Math.ceil(row.summary.length / 4) + 8, 0);
  const expectedUsd = tokens * RATE_PER_TOKEN_USD;
  return {
    seeds: rows.length, embed: embed.map((row) => row.key), unchanged: rows.length - embed.length, disable,
    estimatedTokens: tokens, expectedUsd, capUsd: CAP_USD, allowed: expectedUsd <= CAP_USD,
  };
}

async function loadModules() {
  const { createJiti } = createRequire(import.meta.url)("jiti");
  const jiti = createJiti(import.meta.url, { alias: { "@": repo } });
  const [seeds, summary, embedding, models, audit] = await Promise.all([
    jiti.import("@/lib/pose/pose-example-seeds"),
    jiti.import("@/lib/rag/pose-example-summary"),
    jiti.import("@/lib/rag/embedding"),
    jiti.import("@/lib/providers/models"),
    jiti.import("@/lib/server/ai-call-tracking"),
  ]);
  return { ...seeds, ...summary, ...embedding, ...models, ...audit, summary };
}

async function main() {
  const flags = process.argv.slice(2);
  if (flags.length !== 1 || !["--plan", "--apply"].includes(flags[0])) throw new Error("usage: node scripts/backfill-pose-example-seeds.mjs --plan|--apply");
  const apply = flags[0] === "--apply";
  const url = process.env.REBUILD_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.REBUILD_SUPABASE_SECRET_OR_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !secret) throw new Error("supabase_credentials_missing");
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const lock = path.join(repo, "artifacts/rag/pose-seed-backfill.lock");
  if (apply) {
    mkdirSync(path.dirname(lock), { recursive: true, mode: 0o700 });
    try { closeSync(openSync(lock, "wx", 0o600)); } catch { throw new Error("backfill_lock_exists"); }
  }
  try {
    const m = await loadModules();
    const rows = seedRows(m.POSE_EXAMPLE_SEEDS, m.summary);
    const { data: existing, error } = await sb.from("pose_examples")
      .select("seed_key,enabled,pose_signature,summary")
      .eq("source_kind", "seed").eq("summary_version", m.POSE_SUMMARY_VERSION).eq("embedding_model", m.EMBEDDING_MODEL_DEFAULT);
    if (error) throw new Error(error.code === "42P01" || error.code === "PGRST205" ? "migration_missing" : "catalogue_read_failed");
    const plan = seedPlan(rows, existing ?? []);
    console.log(JSON.stringify({ mode: flags[0], summaryVersion: m.POSE_SUMMARY_VERSION, model: m.EMBEDDING_MODEL_DEFAULT, ...plan }));
    if (!plan.allowed) throw new Error("forecast_above_budget");
    if (!apply || (!plan.embed.length && !plan.disable.length)) return;

    const apiKey = process.env.OPENAI_API_KEY || process.env.REBUILD_OPENAI_PROD_API_KEY || process.env.REBUILD_OPENAI_API_KEY;
    if (plan.embed.length && !apiKey) throw new Error("openai_key_missing");
    if (plan.embed.length && process.env.OPENAI_BASE_URL && process.env.OPENAI_BASE_URL !== "https://api.openai.com/v1") throw new Error("unexpected_openai_base_url");
    if (apiKey) process.env.OPENAI_API_KEY = apiKey;
    if (plan.embed.length) {
      const { error: auditError } = await sb.from("ai_call_events").select("id").limit(0);
      if (auditError) throw new Error("ai_tracking_unavailable");
    }
    const tally = { stored: 0, embeddingErrors: 0, storeErrors: 0, auditWriteErrors: 0, disabled: 0 };
    const writeEvent = async (event) => {
      const { error: writeError } = await sb.from("ai_call_events").insert(event);
      if (writeError) { tally.auditWriteErrors++; throw new Error("ai_tracking_write_failed"); }
    };
    const traceId = randomUUID();
    const byKey = new Map(rows.map((row) => [row.key, row]));
    try {
      for (const key of plan.embed) {
        const row = byKey.get(key);
        let vector;
        try {
          ({ vector } = await m.embedSceneSummary(row.summary, { operation: "pose_example_seed_embedding", traceId, writeEvent, sourceKind: "seed" }));
        } catch {
          tally.embeddingErrors++;
          if (tally.embeddingErrors >= 3) throw new Error("embedding_error_limit");
          continue;
        }
        const { error: storeError } = await sb.rpc("store_pose_example_seed", {
          p_key: row.key, p_summary_version: m.POSE_SUMMARY_VERSION, p_rig_version: m.POSE_EXAMPLE_RIG_VERSION,
          p_contract: m.POSE_EXAMPLE_CONTRACT, p_model: m.EMBEDDING_MODEL_DEFAULT, p_summary: row.summary,
          p_signature: row.signature, p_pose: row.pose, p_embedding: JSON.stringify(vector),
        });
        if (storeError) { tally.storeErrors++; continue; }
        tally.stored++;
      }
      if (plan.disable.length) {
        const { data, error: disableError } = await sb.rpc("disable_pose_example_seeds", {
          p_keep: rows.map((row) => row.key), p_summary_version: m.POSE_SUMMARY_VERSION, p_model: m.EMBEDDING_MODEL_DEFAULT,
        });
        if (disableError) tally.storeErrors++;
        else tally.disabled = typeof data === "number" ? data : 0;
      }
    } finally {
      console.log(JSON.stringify(tally));
    }
  } finally {
    if (apply) rmSync(lock, { force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const safeErrors = new Set([
    "usage: node scripts/backfill-pose-example-seeds.mjs --plan|--apply", "supabase_credentials_missing", "backfill_lock_exists",
    "migration_missing", "catalogue_read_failed", "forecast_above_budget", "openai_key_missing", "unexpected_openai_base_url",
    "ai_tracking_unavailable", "embedding_error_limit", "seed_pose_invalid", "seed_list_invalid",
  ]);
  main().catch((error) => {
    console.error(safeErrors.has(error?.message) ? error.message : "pose_seed_backfill_failed");
    process.exitCode = 1;
  });
}
