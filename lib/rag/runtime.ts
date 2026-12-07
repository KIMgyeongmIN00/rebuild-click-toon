// Server only. Retrieval operates on the generation row's authenticated owner.
import type { SupabaseClient } from "@supabase/supabase-js";
import { imageExtension } from "@/lib/generation/image-format";
import { EMBEDDING_MODEL_DEFAULT } from "@/lib/providers/models";
import { SCENE_ANALYSIS_VERSION } from "@/lib/providers/scene-analysis";
import type { ReferenceImage } from "@/lib/providers/types";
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

type SearchInput = Parameters<typeof captureVisualScene>[0] & {
  ownerId: string;
  generationId: string;
  traceId?: string;
  excludedPaths: string[];
};
type SearchResult = { examples?: VisualAnalysisExample[]; compositionImage?: ReferenceImage };

async function readEligibleSource(sb: SupabaseClient, match: VisualMatch, ownerId: string, signal: AbortSignal) {
  const query = sb.from("visual_embedding_sources").select("source_bucket")
    .eq("source_kind", match.sourceKind).eq("source_id", match.sourceId)
    .eq("source_path", match.sourcePath).eq("corpus", match.corpus);
  const scoped = match.corpus === "owner" ? query.eq("owner_id", ownerId) : query;
  const { data, error } = await scoped.abortSignal(signal).limit(1).maybeSingle();
  return error ? null : data?.source_bucket as string | undefined;
}

async function findReference(sb: SupabaseClient, candidates: VisualMatch[], ownerId: string, signal: AbortSignal): Promise<ReferenceImage | undefined> {
  for (const candidate of candidates) {
    signal.throwIfAborted();
    const bucket = await readEligibleSource(sb, candidate, ownerId, signal);
    if (!bucket || (bucket !== "results" && bucket !== "r2")) continue;
    signal.throwIfAborted();
    const { data, error } = bucket === "r2" ? await downloadCuratedImage(candidate.sourcePath) : await downloadImage(bucket, candidate.sourcePath);
    if (error || !data || !imageExtension(data.type) || data.size <= 0 || data.size > MAX_REFERENCE_BYTES) continue;
    const buffer = Buffer.from(await data.arrayBuffer());
    // Visibility or curated approval may have changed while Storage was reading the image.
    if (await readEligibleSource(sb, candidate, ownerId, signal) === bucket) return { buffer, mime: data.type };
  }
}

async function retrieve(
  sb: SupabaseClient, input: SearchInput, flags: ReturnType<typeof visualRagFlags>, signal: AbortSignal, result: SearchResult,
): Promise<void> {
  const scene = captureVisualScene(input);
  if (!scene) return;
  const summary = formatSceneSummary(scene);
  const { vector } = await embedSceneSummary(summary, {
    operation: "rag_query_embedding", generationId: input.generationId, traceId: input.traceId,
  }, signal);
  signal.throwIfAborted();

  const args = { p_query: JSON.stringify(vector), p_model: EMBEDDING_MODEL_DEFAULT, p_version: SCENE_ANALYSIS_VERSION };
  const [shared, owner] = await Promise.all([
    sb.rpc("match_visual_embeddings_shared", {
      ...args,
      p_min_similarity: flags.analysis ? ANALYSIS_RAG_THRESHOLD : GENERATION_RAG_THRESHOLD,
      p_match_count: flags.generation ? GENERATION_RAG_CANDIDATES : ANALYSIS_RAG_K,
    }).abortSignal(signal),
    flags.analysis && input.ownerId
      ? sb.rpc("match_visual_embeddings_owner", {
        ...args, p_owner: input.ownerId, p_min_similarity: ANALYSIS_RAG_THRESHOLD, p_match_count: ANALYSIS_RAG_K,
      }).abortSignal(signal)
      : null,
  ]);
  signal.throwIfAborted();
  const sharedRows = Array.isArray(shared.data) && !shared.error ? shared.data : [];
  const ownerRows = Array.isArray(owner?.data) && !owner.error ? owner.data : [];
  const options = { query: scene, generationId: input.generationId, excludedPaths: input.excludedPaths };

  const analysis = flags.analysis ? selectVisualMatches({ owner: ownerRows, shared: sharedRows.slice(0, ANALYSIS_RAG_K) }, {
    ...options, count: ANALYSIS_RAG_K, threshold: ANALYSIS_RAG_THRESHOLD,
  }) : [];
  const generation = flags.generation ? selectVisualMatches({ owner: [], shared: sharedRows }, {
    ...options, count: GENERATION_RAG_CANDIDATES, threshold: GENERATION_RAG_THRESHOLD, sharedOnly: true,
  }) : [];
  await Promise.allSettled([
    Promise.all(analysis.map(async (match) => {
      const bucket = await readEligibleSource(sb, match, input.ownerId, signal);
      return bucket ? match.example : null;
    })).then((examples) => {
      if (!signal.aborted) result.examples = examples.filter((example) => example !== null);
    }),
    findReference(sb, generation, input.ownerId, signal).then((image) => {
      if (!signal.aborted) result.compositionImage = image;
    }),
  ]);
}

export async function prepareVisualRag(
  sb: SupabaseClient, input: SearchInput, flags: ReturnType<typeof visualRagFlags>,
): Promise<SearchResult> {
  if (!flags.analysis && !flags.generation) return {};
  const controller = new AbortController();
  const result: SearchResult = {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      retrieve(sb, input, flags, controller.signal, result),
      new Promise<void>((resolve) => {
        timer = setTimeout(() => { controller.abort(); resolve(); }, SEARCH_BUDGET_MS);
      }),
    ]);
  } catch {
    // Retrieval and storage are optional. Provider or DB errors must not fail the generation.
  } finally {
    clearTimeout(timer);
  }
  return result;
}
