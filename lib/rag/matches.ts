import { z } from "zod";
import { facingConflicts } from "@/lib/generation/scene-facing";
import type { Facing } from "@/lib/providers/scene-analysis";
import { parseVisualAnalysis, visualAnalysisExample, visualSceneOfAnalysis, type VisualScene } from "./scene";

export const ANALYSIS_RAG_THRESHOLD = 0.80;
export const ANALYSIS_RAG_K = 2;
export const GENERATION_RAG_THRESHOLD = 0.85;
export const GENERATION_RAG_CANDIDATES = 3;

const matchRow = z.object({
  source_kind: z.enum(["result", "ref", "render", "pose"]),
  source_id: z.string().uuid(),
  source_path: z.string().min(1),
  analysis_json: z.unknown(),
  similarity: z.number().finite().min(-1).max(1),
});
type Corpus = "owner" | "shared";
type MatchInputs = { owner: readonly unknown[]; shared: readonly unknown[] };
type MatchOptions = {
  query: VisualScene;
  threshold: number;
  count: number;
  generationId?: string;
  excludedPaths?: readonly string[];
  sharedOnly?: boolean;
};

function checkedMatch(value: unknown, corpus: Corpus) {
  const { data } = matchRow.safeParse(value);
  if (!data) return null;
  const analysis = parseVisualAnalysis(data.analysis_json);
  if (!analysis) return null;
  return {
    corpus, sourceKind: data.source_kind, sourceId: data.source_id, sourcePath: data.source_path,
    analysis, example: visualAnalysisExample(analysis), similarity: data.similarity,
  };
}

export type VisualMatch = NonNullable<ReturnType<typeof checkedMatch>>;

function directionsConflict(a: Facing, b: Facing): boolean {
  return facingConflicts(a, b) ||
    (a.endsWith("_left") && b.endsWith("_right")) ||
    (a.endsWith("_right") && b.endsWith("_left"));
}

function sameComposition(query: VisualScene, candidate: VisualScene): boolean {
  if (query.figures.length !== candidate.figures.length || query.cameraAngle !== candidate.cameraAngle) return false;
  if (query.shot && candidate.shot && query.shot !== candidate.shot) return false;
  return query.figures.every((figure, i) => {
    const other = candidate.figures[i];
    const side = figure.placement.split("; ")[0];
    const otherSide = other.placement.split("; ")[0];
    return (side === "unknown" || otherSide === "unknown" || side === otherSide) &&
      !directionsConflict(figure.bodyFacing, other.bodyFacing) && !directionsConflict(figure.headFacing, other.headFacing);
  });
}

/** RPC provenance defines the corpus. Filters and ordering earn no authority from model output. */
export function selectVisualMatches(matches: MatchInputs, options: MatchOptions): VisualMatch[] {
  const from = (corpus: Corpus) => matches[corpus].flatMap((row) => {
    const match = checkedMatch(row, corpus);
    if (!match || match.similarity < options.threshold || match.sourceId === options.generationId ||
      options.excludedPaths?.includes(match.sourcePath)) return [];
    if (options.sharedOnly && match.sourceKind !== "result" && match.sourceKind !== "ref") return [];
    return sameComposition(options.query, visualSceneOfAnalysis(match.analysis)) ? [match] : [];
  });
  const ranked = [...(options.sharedOnly ? [] : from("owner")), ...from("shared")].sort((a, b) =>
    b.similarity - a.similarity || Number(b.corpus === "owner") - Number(a.corpus === "owner") ||
    a.sourceId.localeCompare(b.sourceId));
  const sources = new Set<string>();
  const examples = new Set<string>();
  const selected: VisualMatch[] = [];
  for (const match of ranked) {
    if (selected.length >= options.count) break;
    const source = `${match.sourceKind}:${match.sourcePath}`;
    const example = JSON.stringify(match.example);
    if (sources.has(source) || (!options.sharedOnly && examples.has(example))) continue;
    sources.add(source);
    examples.add(example);
    selected.push(match);
  }
  return selected;
}
