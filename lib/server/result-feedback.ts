// Server only. Result feedback records (bootstrap/0021). Every value about retrieval comes
// from the server's own run (the generation worker's audit, the photo route's retrieval
// summary), never from the browser. Recording never throws: an analysis or a generation
// succeeds exactly as before when 0021 is missing or the database fails.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { logFailure } from "@/lib/server/log";
import type { PoseRagSummary } from "@/lib/rag/pose-example-search";
import { BAD_REASONS, type BadReason, type FeedbackSurface, type ResultRating } from "@/lib/ui/result-feedback";

/** The photo route waits at most this long for its feedback row. */
export const PHOTO_FEEDBACK_BUDGET_MS = 1_500;

/** 0021 not applied: PostgREST cannot find the function or table, or Postgres says so. */
export function isMissingFeedbackSchema(error: { code?: string } | null | undefined): boolean {
  return !!error && ["PGRST202", "PGRST205", "42883", "42P01"].includes(error.code ?? "");
}

const outcome = z.string().regex(/^[a-z_]{1,32}$/);
const count = z.number().int().min(0).max(32);
// Only the fields read here; anything else in the audit is ignored.
const generationAuditSchema = z.object({
  preAnalysis: z.object({ outcome: z.string() }).passthrough().optional(),
  rag: z.object({ outcome, analysisExamples: count, referenceImage: z.boolean() }).passthrough().optional(),
}).passthrough();

/**
 * What actually went into a finished pose generation (GenerationRunResult.audit). The analysis
 * examples count only when the analysis that carried them was applied (pre-analysis "ok").
 * No `rag` means every retrieval switch was off.
 */
export function generationRagRecord(audit: unknown) {
  const parsed = generationAuditSchema.safeParse(audit);
  if (!parsed.success) return null;
  const { rag, preAnalysis } = parsed.data;
  if (!rag) return { p_enabled: false, p_outcome: "off", p_analysis_examples: 0, p_reference_image: false };
  return {
    p_enabled: true,
    p_outcome: rag.outcome,
    p_analysis_examples: preAnalysis?.outcome === "ok" ? rag.analysisExamples : 0,
    p_reference_image: rag.referenceImage,
  };
}

const errorName = (error: unknown) => ({ name: (error as { name?: unknown } | null)?.name });

/** After markDone. Concept and demo results are skipped by the database function. Never throws. */
export async function recordGenerationRag(generationId: string, audit: unknown, sb?: SupabaseClient): Promise<void> {
  try {
    const record = generationRagRecord(audit);
    if (!record) { logFailure("result feedback record skipped", { name: "InvalidAudit" }, { generationId }); return; }
    const { error } = await (sb ?? serverSupabase()).rpc("record_generation_rag", { p_generation: generationId, ...record });
    if (error && !isMissingFeedbackSchema(error)) logFailure("result feedback record failed", { code: error.code }, { generationId });
  } catch (error) {
    logFailure("result feedback record failed", errorName(error), { generationId });
  }
}

/**
 * One row for a successful photo analysis; its id is the only thing the browser gets.
 * `summary` is null when retrieval was off or did not answer. Returns null on any failure.
 */
export async function createPhotoPoseFeedback(
  owner: string, enabled: boolean, summary: PoseRagSummary | null,
  { sb, budgetMs = PHOTO_FEEDBACK_BUDGET_MS }: { sb?: SupabaseClient; budgetMs?: number } = {},
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budgetMs);
  try {
    const adopted = summary?.adopted;
    const examples = typeof adopted === "number" && Number.isSafeInteger(adopted) ? Math.min(32, Math.max(0, adopted)) : 0;
    const { data, error } = await (sb ?? serverSupabase()).rpc("create_photo_pose_feedback", {
      p_owner: owner, p_enabled: enabled, p_outcome: enabled ? (summary?.outcome ?? "error") : "off", p_pose_examples: examples,
    }).abortSignal(controller.signal);
    if (error) {
      if (!isMissingFeedbackSchema(error)) logFailure("photo feedback record failed", { code: error.code });
      return null;
    }
    return typeof data === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data) ? data : null;
  } catch (error) {
    logFailure("photo feedback record failed", errorName(error));
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const detailSchema = z.object({ state: z.string(), reason: z.enum(BAD_REASONS).nullable() });
export type GenerationFeedbackDetail = { state: FeedbackState; reason: BadReason | null };

/** One pose result's rating and reason. Before 0033 the rating alone, through the 0021 function. Throws the database's error. */
export async function readGenerationFeedback(owner: string, id: string): Promise<GenerationFeedbackDetail> {
  const sb = serverSupabase(), target = { p_owner: owner, p_generation: id };
  return detail(await sb.rpc("get_generation_feedback_detail", target), () => sb.rpc("get_generation_feedback", target));
}

export async function writeGenerationFeedback(owner: string, id: string, rating: ResultRating | null, reason: BadReason | null, surface: FeedbackSurface): Promise<GenerationFeedbackDetail> {
  const sb = serverSupabase(), target = { p_owner: owner, p_generation: id, p_rating: rating };
  return detail(await sb.rpc("set_generation_feedback_detail", { ...target, p_reason: reason, p_surface: surface }), () => sb.rpc("set_generation_feedback", target));
}

type Answer = { data: unknown; error: { code?: string } | null };
async function detail(answer: Answer, before0033: () => PromiseLike<Answer>): Promise<GenerationFeedbackDetail> {
  if (isMissingFeedbackSchema(answer.error)) {
    const older = await before0033();
    if (older.error) throw older.error;
    answer = { data: { state: older.data, reason: null }, error: null };
  }
  if (answer.error) throw answer.error;
  const parsed = detailSchema.safeParse(answer.data);
  const state = parsed.success ? feedbackState(parsed.data.state) : null;
  if (!parsed.success || !state) throw new Error("unexpected feedback state");
  return { state, reason: parsed.data.reason };
}

/** What the feedback functions answer. */
export type FeedbackState = "not_found" | "not_eligible" | ResultRating | "none";
const STATES: readonly string[] = ["not_found", "not_eligible", "good", "bad", "none"];
export const feedbackState = (value: unknown): FeedbackState | null =>
  typeof value === "string" && STATES.includes(value) ? value as FeedbackState : null;
/** The rating a screen shows for a state. */
export const ratingOf = (state: FeedbackState): ResultRating | null => state === "good" || state === "bad" ? state : null;
