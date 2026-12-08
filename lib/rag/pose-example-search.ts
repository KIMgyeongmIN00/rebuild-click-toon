// Server only. Photo-pose example retrieval for app/api/reference-pose (PHOTO_POSE_RAG).
//
// After the observation, each observed person's structured poseKey becomes the same deterministic
// text the examples were indexed with (pose-example-summary.ts). One embedding per person, one
// scoped search (0020 match_pose_examples: seeds and public works shared, private works for their
// owner only, the source re-checked at query time), then a deterministic check of the candidates'
// own pose words against the observed ones. The adopted examples replace the fixed example list
// in the estimate prompt. Anything short of that (no usable key, nothing close enough, an error,
// the time budget, the migration missing) returns null: the caller sends the fixed list as before.
// The uploaded photo is never stored or indexed here; only the derived words are embedded.
import type { SupabaseClient } from "@supabase/supabase-js";
import { seedMeaning } from "@/lib/pose/pose-example-seeds";
import type { SemanticPose } from "@/lib/pose/ultimate-rig-semantic-pose";
import { EMBEDDING_MODEL_DEFAULT } from "@/lib/providers/models";
import { logFailure } from "@/lib/server/log";
import { embedSceneSummary } from "./embedding";
import {
  POSE_EXAMPLE_CONTRACT, POSE_EXAMPLE_RIG_VERSION, POSE_SUMMARY_VERSION, knownTraitCount, parseExamplePose,
  poseSignature, poseSummary, poseTraits, traitAgreement, traitsFromPoseKey, type PoseTraits,
} from "./pose-example-summary";

/** Shares the 120-second client timeout with two model calls; retrieval gives up long before. */
export const POSE_RAG_BUDGET_MS = 4_000;
export const POSE_RAG_CANDIDATES = 12;
// Initial values, not measured. Templated pose texts sit close together in embedding space, so the
// similarity floor only drops unrelated rows; the deterministic word agreement decides.
export const POSE_RAG_MIN_SIMILARITY = 0.5;
export const POSE_RAG_MIN_AGREEMENT = 0.7;
/** A query needs this many known words (of 13) to be searched at all. */
export const POSE_RAG_MIN_KNOWN = 5;
export const POSE_RAG_PER_PERSON = 2;
export const POSE_RAG_MAX_EXAMPLES = 4;

export function photoPoseRagEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.PHOTO_POSE_RAG === "true";
}

type Outcome = "adopted" | "no_query" | "no_candidates" | "below_threshold" | "not_migrated" | "error" | "timeout";
type Stage = "embedding" | "search" | "unknown";
export type PoseRagSummary = {
  outcome: Outcome;
  failedStage: Stage | null;
  people: number;
  /** People with enough known words to search. */
  queried: number;
  /** Rows the searches returned, at any score. */
  candidates: number;
  topSimilarity: number | null;
  /** Similarity of each adopted example. */
  similarities: number[];
  adopted: number;
  shared: number;
  owner: number;
  durationMs: number;
};

type Row = { exampleId: string; sourceKind: "seed" | "result"; seedKey: string | null; corpus: "shared" | "owner"; similarity: number; pose: Required<SemanticPose>; traits: PoseTraits };
type Adopted = Row & { person: number; agreement: number };

/** RPC provenance and the parsed pose are all that is used; the stored text never reaches a prompt. */
function parseRow(value: unknown): Row | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.example_id !== "string" || !/^[0-9a-f-]{36}$/.test(row.example_id)) return null;
  if (row.source_kind !== "seed" && row.source_kind !== "result") return null;
  if (row.corpus !== "shared" && row.corpus !== "owner") return null;
  if (typeof row.similarity !== "number" || !Number.isFinite(row.similarity) || Math.abs(row.similarity) > 1) return null;
  const seedKey = typeof row.seed_key === "string" ? row.seed_key : null;
  const pose = parseExamplePose(row.pose_json);
  const traits = pose ? poseTraits(pose) : null;
  if (!pose || !traits) return null;
  return { exampleId: row.example_id, sourceKind: row.source_kind, seedKey, corpus: row.corpus, similarity: row.similarity, pose, traits };
}

/** Candidates for one person, best first: same stance, enough agreeing words, then similarity. */
export function selectPoseExamples(query: PoseTraits, rows: readonly unknown[]): (Row & { agreement: number })[] {
  return rows.flatMap((value) => {
    const row = parseRow(value);
    if (!row || row.similarity < POSE_RAG_MIN_SIMILARITY) return [];
    if (query.stance && row.traits.stance !== query.stance) return [];
    const { agreement } = traitAgreement(query, row.traits);
    return agreement >= POSE_RAG_MIN_AGREEMENT ? [{ ...row, agreement }] : [];
  }).sort((a, b) => b.agreement - a.agreement || b.similarity - a.similarity || a.exampleId.localeCompare(b.exampleId));
}

const words = (traits: PoseTraits) => poseSummary(traits).replace(/^figure pose v\d+\. /, "").replace(/\.$/, "");

/** Trusted text only: reviewed seed meanings from code, the fixed vocabulary and numbers. */
export function poseExamplesPrompt(adopted: readonly Adopted[]): string {
  return [
    "REFERENCE POSES in this output format (unlisted angle controls are 0). These were retrieved as poses close to what was observed, for the format and as nearby examples only: the image and the observation come first, and no example is the answer to copy.",
    ...adopted.map((example) => {
      const meaning = example.sourceKind === "seed" ? seedMeaning(example.seedKey) : null;
      return `- close to person ${example.person + 1} (${meaning ?? words(example.traits)}): ${JSON.stringify(example.pose)}`;
    }),
  ].join("\n");
}

type Deps = { sb: SupabaseClient; embed?: typeof embedSceneSummary; budgetMs?: number };
type Input = { ownerId: string; traceId: string; poseKeys: readonly unknown[] };

const isMissing = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "PGRST202" || code === "PGRST205" || code === "42883" || code === "42P01";
};

/** Never throws. `text` is null whenever the caller should keep the fixed examples. */
export async function retrievePoseExamples(input: Input, { sb, embed = embedSceneSummary, budgetMs = POSE_RAG_BUDGET_MS }: Deps):
  Promise<{ text: string | null; summary: PoseRagSummary }> {
  const startedAt = Date.now();
  const queries = input.poseKeys.map((key) => {
    const traits = traitsFromPoseKey(key);
    return traits && knownTraitCount(traits) >= POSE_RAG_MIN_KNOWN ? traits : null;
  });
  const summary: PoseRagSummary = {
    outcome: "no_query", failedStage: null, people: input.poseKeys.length, queried: queries.filter(Boolean).length,
    candidates: 0, topSimilarity: null, similarities: [], adopted: 0, shared: 0, owner: 0, durationMs: 0,
  };
  const finish = (text: string | null) => {
    summary.durationMs = Date.now() - startedAt;
    console.info("[rag] pose examples", { traceId: input.traceId, ...summary });
    return { text, summary };
  };
  if (!summary.queried) return finish(null);

  const controller = new AbortController();
  let stage: Stage = "embedding";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const scores: number[] = [];
  try {
    const search = Promise.all(queries.map(async (query, person) => {
      if (!query) return [];
      const { vector } = await embed(poseSummary(query), { operation: "photo_pose_query_embedding", traceId: input.traceId }, controller.signal);
      controller.signal.throwIfAborted();
      stage = "search";
      const { data, error } = await sb.rpc("match_pose_examples", {
        p_query: JSON.stringify(vector), p_owner: input.ownerId, p_model: EMBEDDING_MODEL_DEFAULT,
        p_summary_version: POSE_SUMMARY_VERSION, p_rig_version: POSE_EXAMPLE_RIG_VERSION, p_contract: POSE_EXAMPLE_CONTRACT,
        p_match_count: POSE_RAG_CANDIDATES,
      }).abortSignal(controller.signal);
      if (error) throw Object.assign(new Error("search failed"), { code: error.code, status: (error as { status?: number }).status });
      const rows = Array.isArray(data) ? data : [];
      for (const row of rows) {
        const similarity = (row as { similarity?: unknown })?.similarity;
        if (typeof similarity === "number" && Number.isFinite(similarity)) scores.push(similarity);
      }
      return selectPoseExamples(query, rows).map((row) => ({ ...row, person }));
    }));
    const timeout = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), budgetMs); });
    const result = await Promise.race([search, timeout]);
    if (result === "timeout") {
      controller.abort();
      search.catch(() => {});
      summary.outcome = "timeout";
      summary.failedStage = stage;
      return finish(null);
    }
    summary.candidates = scores.length;
    summary.topSimilarity = scores.length ? Math.round(Math.max(...scores) * 1e4) / 1e4 : null;

    // Up to two per person, the same pose (dedupe grid) once, at most four in all.
    const seen = new Set<string>();
    const adopted: Adopted[] = [];
    for (const perPerson of result) {
      let taken = 0;
      for (const row of perPerson) {
        if (taken >= POSE_RAG_PER_PERSON || adopted.length >= POSE_RAG_MAX_EXAMPLES) break;
        const signature = poseSignature(row.pose);
        if (seen.has(signature)) continue;
        seen.add(signature);
        adopted.push(row);
        taken++;
      }
    }
    summary.adopted = adopted.length;
    summary.similarities = adopted.map((row) => Math.round(row.similarity * 1e4) / 1e4);
    summary.shared = adopted.filter((row) => row.corpus === "shared").length;
    summary.owner = adopted.length - summary.shared;
    if (!adopted.length) {
      summary.outcome = scores.length ? "below_threshold" : "no_candidates";
      return finish(null);
    }
    summary.outcome = "adopted";
    return finish(poseExamplesPrompt(adopted));
  } catch (error) {
    controller.abort();
    summary.outcome = isMissing(error) ? "not_migrated" : "error";
    summary.failedStage = stage;
    // Codes only: provider and DB messages can quote request details.
    const info = (error ?? {}) as { name?: unknown; code?: unknown; status?: unknown };
    if (summary.outcome === "error") logFailure("pose example retrieval failed", { name: info.name, code: info.code, status: info.status }, { traceId: input.traceId, stage });
    return finish(null);
  } finally {
    clearTimeout(timer);
  }
}
