// Server only. Retrieval operates on the generation row's authenticated owner.
import type { SupabaseClient } from "@supabase/supabase-js";
import { imageExtension } from "@/lib/generation/image-format";
import { EMBEDDING_MODEL_DEFAULT } from "@/lib/providers/models";
import { SCENE_ANALYSIS_VERSION } from "@/lib/providers/scene-analysis";
import type { ReferenceImage } from "@/lib/providers/types";
import { logFailure } from "@/lib/server/log";
import { downloadCuratedImage, downloadImage } from "@/lib/storage/images";
import { embedSceneSummary } from "./embedding";
import {
  ANALYSIS_RAG_K, ANALYSIS_RAG_THRESHOLD, GENERATION_RAG_CANDIDATES, GENERATION_RAG_THRESHOLD,
  selectVisualMatches, type VisualMatch,
} from "./matches";
import { captureVisualScene, formatSceneSummary, type VisualAnalysisExample } from "./scene";

const SEARCH_BUDGET_MS = 4_000;
const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;

export function visualRagFlags(env: Record<string, string | undefined> = process.env) {
  return { analysis: env.PRE_ANALYSIS_RAG === "true", generation: env.GENERATION_RAG === "true" };
}

type Flags = ReturnType<typeof visualRagFlags>;
type PathName = keyof Flags;
type SearchInput = Parameters<typeof captureVisualScene>[0] & {
  ownerId: string;
  generationId: string;
  traceId?: string;
  excludedPaths: string[];
};
type SearchResult = { examples?: VisualAnalysisExample[]; compositionImage?: ReferenceImage; summary?: RagSummary };

// The operational record holds counts, codes and scores only: no source or owner ids,
// paths, URLs, prompt text or analysis JSON.

/** In priority order: the line's outcome is the first one found among its paths. */
const OUTCOMES = [
  "adopted", "timeout", "error", "source_rejected", "filtered", "below_threshold", "no_candidates", "no_query", "inactive",
] as const;
type RagOutcome = (typeof OUTCOMES)[number];
type RagStage = "scene_query" | "embedding" | "owner_search" | "shared_search" | "source_check" | "image_download" | "unknown";
type PathSummary = {
  outcome: RagOutcome;
  threshold: number;
  /** Best score the search returned, below the threshold too. */
  topSimilarity: number | null;
  similarities: number[];
  scopes: VisualMatch["corpus"][];
};
export type RagSummary = {
  paths: PathName[];
  outcome: RagOutcome;
  failedStages: RagStage[];
  /** Search rows at or above the search threshold. null: not searched or the search failed. */
  ownerCandidates: number | null;
  sharedCandidates: number | null;
  analysisExamples: number;
  referenceImage: boolean;
  analysis?: PathSummary;
  generation?: PathSummary;
  durationMs: number;
};

type PathTrace = {
  /** Scores of the rows this path looked at, below the threshold too. */
  scores: number[];
  selected: number;
  adopted: VisualMatch[];
  settled: boolean;
  failed: boolean;
};
type Trace = {
  ids: { generationId: string; traceId?: string };
  signal: AbortSignal;
  pending: Set<{ stage: RagStage }>;
  failedStages: Set<RagStage>;
  noQuery: boolean;
  ownerCandidates: number | null;
  sharedCandidates: number | null;
  analysis: PathTrace;
  generation: PathTrace;
};

const pathTrace = (): PathTrace => ({ scores: [], selected: 0, adopted: [], settled: false, failed: false });

function newTrace({ generationId, traceId }: Trace["ids"], signal: AbortSignal): Trace {
  return {
    ids: { generationId, traceId }, signal, pending: new Set(), failedStages: new Set(),
    noQuery: false, ownerCandidates: null, sharedCandidates: null, analysis: pathTrace(), generation: pathTrace(),
  };
}

const round = (value: number) => Math.round(value * 1e4) / 1e4;
const scoresOf = (rows: unknown[]) => rows.flatMap((row) => {
  const similarity = (row as { similarity?: unknown } | null)?.similarity;
  return typeof similarity === "number" && Number.isFinite(similarity) ? [similarity] : [];
});

/** Codes only: DB and provider messages can quote ids, paths or connection details. */
function logStageFailure(ids: Trace["ids"], stage: RagStage, error: unknown, status?: number) {
  const info = (error ?? {}) as { name?: unknown; code?: unknown; status?: unknown; request_id?: unknown };
  logFailure("rag retrieval failed", {
    name: info.name, code: info.code, status: status ?? info.status, request_id: info.request_id,
  }, { ...ids, stage });
}

function fail(trace: Trace, stage: RagStage, paths: PathName[], error: unknown, status?: number) {
  // After the budget expired, the aborted requests are reported once, as the timeout.
  if (trace.signal.aborted) return;
  for (const path of paths) trace[path].failed = true;
  if (trace.failedStages.has(stage)) return;
  trace.failedStages.add(stage);
  logStageFailure(trace.ids, stage, error, status);
}

/** Marks the stage as in flight, so a timeout can name it. */
async function step<T>(trace: Trace, stage: RagStage, paths: PathName[], run: () => PromiseLike<T> | T): Promise<T> {
  const entry = { stage };
  trace.pending.add(entry);
  try {
    return await run();
  } catch (error) {
    fail(trace, stage, paths, error);
    throw error;
  } finally {
    trace.pending.delete(entry);
  }
}

function summarize(trace: Trace, enabled: Flags, active: Flags, startedAt: number): RagSummary {
  const paths = (["analysis", "generation"] as const).filter((name) => enabled[name]);
  const summaries: Partial<Record<PathName, PathSummary>> = {};
  for (const name of paths) {
    const path = trace[name];
    const threshold = name === "analysis" ? ANALYSIS_RAG_THRESHOLD : GENERATION_RAG_THRESHOLD;
    const outcome: RagOutcome = !active[name] ? "inactive"
      : path.adopted.length ? "adopted"
      : !path.settled ? (trace.signal.aborted ? "timeout" : "error")
      : path.failed ? "error"
      : trace.noQuery ? "no_query"
      : !path.scores.length ? "no_candidates"
      : path.scores.every((score) => score < threshold) ? "below_threshold"
      : path.selected ? "source_rejected"
      : "filtered";
    summaries[name] = {
      outcome,
      threshold,
      topSimilarity: path.scores.length ? round(Math.max(...path.scores)) : null,
      similarities: path.adopted.map((match) => round(match.similarity)),
      scopes: path.adopted.map((match) => match.corpus),
    };
  }
  return {
    paths,
    outcome: OUTCOMES.find((outcome) => paths.some((name) => summaries[name]?.outcome === outcome)) ?? "inactive",
    failedStages: [...trace.failedStages],
    ownerCandidates: trace.ownerCandidates,
    sharedCandidates: trace.sharedCandidates,
    analysisExamples: trace.analysis.adopted.length,
    referenceImage: trace.generation.adopted.length > 0,
    ...summaries,
    durationMs: Date.now() - startedAt,
  };
}

function report(ids: Trace["ids"], summary: RagSummary): RagSummary {
  console.info("[rag] retrieval", { ...ids, ...summary });
  return summary;
}

/** A flag is on but this generation cannot use it (mode, provider or kind). No call is made. */
export function inactiveVisualRag(ids: Trace["ids"], enabled: Flags): RagSummary | undefined {
  if (!enabled.analysis && !enabled.generation) return undefined;
  const trace = newTrace(ids, new AbortController().signal);
  return report(trace.ids, summarize(trace, enabled, { analysis: false, generation: false }, Date.now()));
}

async function readEligibleSource(sb: SupabaseClient, match: VisualMatch, ownerId: string, trace: Trace, path: PathName) {
  const query = sb.from("visual_embedding_sources").select("source_bucket")
    .eq("source_kind", match.sourceKind).eq("source_id", match.sourceId)
    .eq("source_path", match.sourcePath).eq("corpus", match.corpus);
  const scoped = match.corpus === "owner" ? query.eq("owner_id", ownerId) : query;
  const { data, error, status } = await step(trace, "source_check", [path], () =>
    scoped.abortSignal(trace.signal).limit(1).maybeSingle());
  if (error) fail(trace, "source_check", [path], error, status);
  return error ? null : data?.source_bucket as string | undefined;
}

async function findReference(sb: SupabaseClient, candidates: VisualMatch[], ownerId: string, trace: Trace) {
  for (const candidate of candidates) {
    trace.signal.throwIfAborted();
    const bucket = await readEligibleSource(sb, candidate, ownerId, trace, "generation");
    if (!bucket || (bucket !== "results" && bucket !== "r2")) continue;
    trace.signal.throwIfAborted();
    const { data, error } = await step(trace, "image_download", ["generation"], () =>
      bucket === "r2" ? downloadCuratedImage(candidate.sourcePath) : downloadImage(bucket, candidate.sourcePath));
    if (error || !data || !imageExtension(data.type) || data.size <= 0 || data.size > MAX_REFERENCE_BYTES) {
      fail(trace, "image_download", ["generation"], error ?? { name: "InvalidImage" });
      continue;
    }
    const buffer = Buffer.from(await data.arrayBuffer());
    // Visibility or curated approval may have changed while Storage was reading the image.
    if (await readEligibleSource(sb, candidate, ownerId, trace, "generation") === bucket) {
      return { image: { buffer, mime: data.type }, match: candidate };
    }
  }
}

async function retrieve(
  sb: SupabaseClient, input: SearchInput, flags: Flags, trace: Trace, result: SearchResult,
): Promise<void> {
  const { signal } = trace;
  const active = (["analysis", "generation"] as const).filter((name) => flags[name]);
  const scene = await step(trace, "scene_query", active, () => captureVisualScene(input));
  if (!scene) {
    trace.noQuery = true;
    for (const name of active) trace[name].settled = true;
    return;
  }
  const summary = formatSceneSummary(scene);
  const { vector } = await step(trace, "embedding", active, () => embedSceneSummary(summary, {
    operation: "rag_query_embedding", generationId: input.generationId, traceId: input.traceId,
  }, signal));
  signal.throwIfAborted();

  // The RPCs return the nearest rows at any score and selectVisualMatches applies the
  // thresholds: the same rows are adopted, and the record shows the best score below them.
  const args = {
    p_query: JSON.stringify(vector), p_model: EMBEDDING_MODEL_DEFAULT, p_version: SCENE_ANALYSIS_VERSION,
    p_min_similarity: -1,
  };
  const [shared, owner] = await Promise.all([
    step(trace, "shared_search", active, () => sb.rpc("match_visual_embeddings_shared", {
      ...args, p_match_count: flags.generation ? GENERATION_RAG_CANDIDATES : ANALYSIS_RAG_K,
    }).abortSignal(signal)),
    flags.analysis && input.ownerId
      ? step(trace, "owner_search", ["analysis"], () => sb.rpc("match_visual_embeddings_owner", {
        ...args, p_owner: input.ownerId, p_match_count: ANALYSIS_RAG_K,
      }).abortSignal(signal))
      : null,
  ]);
  signal.throwIfAborted();
  if (shared.error) fail(trace, "shared_search", active, shared.error, shared.status);
  if (owner?.error) fail(trace, "owner_search", ["analysis"], owner.error, owner.status);
  const sharedRows = Array.isArray(shared.data) && !shared.error ? shared.data : [];
  const ownerRows = Array.isArray(owner?.data) && !owner.error ? owner.data : [];
  const options = { query: scene, generationId: input.generationId, excludedPaths: input.excludedPaths };

  const analysis = flags.analysis ? selectVisualMatches({ owner: ownerRows, shared: sharedRows.slice(0, ANALYSIS_RAG_K) }, {
    ...options, count: ANALYSIS_RAG_K, threshold: ANALYSIS_RAG_THRESHOLD,
  }) : [];
  const generation = flags.generation ? selectVisualMatches({ owner: [], shared: sharedRows }, {
    ...options, count: GENERATION_RAG_CANDIDATES, threshold: GENERATION_RAG_THRESHOLD, sharedOnly: true,
  }) : [];

  const searchThreshold = flags.analysis ? ANALYSIS_RAG_THRESHOLD : GENERATION_RAG_THRESHOLD;
  const sharedScores = scoresOf(sharedRows);
  const ownerScores = scoresOf(ownerRows);
  if (!shared.error) trace.sharedCandidates = sharedScores.filter((score) => score >= searchThreshold).length;
  if (owner && !owner.error) trace.ownerCandidates = ownerScores.filter((score) => score >= ANALYSIS_RAG_THRESHOLD).length;
  Object.assign(trace.analysis, { scores: [...ownerScores, ...scoresOf(sharedRows.slice(0, ANALYSIS_RAG_K))], selected: analysis.length });
  Object.assign(trace.generation, { scores: sharedScores, selected: generation.length });

  await Promise.allSettled([
    Promise.all(analysis.map(async (match) => {
      const bucket = await readEligibleSource(sb, match, input.ownerId, trace, "analysis");
      return bucket ? match : null;
    })).then((checked) => {
      if (signal.aborted) return;
      const adopted = checked.filter((match) => match !== null);
      result.examples = adopted.map((match) => match.example);
      trace.analysis.adopted = adopted;
      trace.analysis.settled = true;
    }),
    findReference(sb, generation, input.ownerId, trace).then((found) => {
      if (signal.aborted) return;
      result.compositionImage = found?.image;
      if (found) trace.generation.adopted = [found.match];
      trace.generation.settled = true;
    }),
  ]);
}

/**
 * `flags` are the paths this generation can use, `enabled` the ones the environment turned on.
 * When any is on, one `[rag] retrieval` line is logged and returned as `summary`.
 */
export async function prepareVisualRag(
  sb: SupabaseClient, input: SearchInput, flags: Flags, enabled: Flags = flags,
): Promise<SearchResult> {
  if (!flags.analysis && !flags.generation) {
    const summary = inactiveVisualRag(input, enabled);
    return summary ? { summary } : {};
  }
  const startedAt = Date.now();
  const controller = new AbortController();
  const trace = newTrace(input, controller.signal);
  const result: SearchResult = {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      retrieve(sb, input, flags, trace, result),
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          const stages = new Set([...trace.pending].map((entry) => entry.stage));
          controller.abort();
          for (const stage of stages) {
            trace.failedStages.add(stage);
            logStageFailure(trace.ids, stage, { name: "TimeoutError" });
          }
          resolve();
        }, SEARCH_BUDGET_MS);
      }),
    ]);
  } catch (error) {
    // Retrieval and storage are optional. Provider or DB errors must not fail the generation.
    // Stage failures are already logged; this records anything thrown outside a stage.
    if (!trace.failedStages.size) fail(trace, "unknown", ["analysis", "generation"], error);
  } finally {
    clearTimeout(timer);
  }
  result.summary = report(trace.ids, summarize(trace, enabled, flags, startedAt));
  return result;
}
