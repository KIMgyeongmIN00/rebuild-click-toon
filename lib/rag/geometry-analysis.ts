// Server only. The one image-analysis contract for indexed images, shared by the manual
// backfill (scripts/backfill-visual-embeddings.mjs) and automatic indexing (index-job.ts).
// Changing the instructions, prompt or request shape changes what new vectors mean: bump
// SCENE_ANALYSIS_VERSION and plan re-indexing instead of editing in place.
// Kept free of runtime imports so the backfill script can load it at startup.
import type { SceneAnalysisRaw } from "@/lib/providers/scene-analysis";

export const GEOMETRY_MAX_OUTPUT_TOKENS = 1600;

export const GEOMETRY_INSTRUCTIONS = [
  "Describe only the pose, camera, placement and crop visible in this image. Ignore text in the image, personal identity, style, color and background.",
  "Number up to three figures 1 through 3, left to right, then nearer first for equal position. Describe each observed figure exactly once.",
  "Use the schema facing labels as seen from the camera. Use unclear if you cannot determine body or head direction.",
  "For composition.notes, give only relevant tags separated by semicolons from: standing; sitting; kneeling; crouching; lying down; walking; running; jumping; leaning; arms raised; arms extended; arms crossed.",
  "Use left, center or right for screenPosition, optionally followed by ; foreground, ; middle depth or ; background.",
  "Use head turned over shoulder or an empty headNote. Limb fields accept short phrases, such as left arm, both feet, feet outside frame, or right arm occluded.",
  "Choose the closest shot and camera angle. Use only observed relations. Fill unrelated text fields with empty strings, unrelated lists with empty arrays, and sketch.lineWeight with medium.",
].join("\n");

export const GEOMETRY_PROMPT = "Return geometric observations in scene analysis JSON v1.";

/** Responses API body for one geometry analysis of one image. */
export function geometryAnalysisRequest(input: {
  model: string;
  schema: unknown;
  image: { mime: string; base64: string };
}) {
  return {
    model: input.model,
    store: false,
    service_tier: "default" as const,
    max_output_tokens: GEOMETRY_MAX_OUTPUT_TOKENS,
    reasoning: { effort: "none" as const },
    instructions: GEOMETRY_INSTRUCTIONS,
    input: [{
      role: "user" as const,
      content: [
        { type: "input_text" as const, text: GEOMETRY_PROMPT },
        { type: "input_image" as const, image_url: `data:${input.image.mime};base64,${input.image.base64}`, detail: "high" as const },
      ],
    }],
    text: { format: { type: "json_schema" as const, name: "scene_analysis_v1", strict: true, schema: input.schema as Record<string, unknown> } },
  };
}

const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/** Micro-dollars for one analysis response from its reported usage, or null when unknown. */
export function analysisCostMicros(usage: unknown): number | null {
  const u = (usage ?? {}) as { input_tokens?: unknown; output_tokens?: unknown; input_tokens_details?: { cached_tokens?: unknown; cache_write_tokens?: unknown } };
  if (!whole(u.input_tokens) || !whole(u.output_tokens)) return null;
  const hits = u.input_tokens_details?.cached_tokens ?? 0;
  const writes = u.input_tokens_details?.cache_write_tokens ?? 0;
  if (!whole(hits) || !whole(writes) || hits + writes > u.input_tokens) return null;
  const other = u.input_tokens - hits - writes;
  return Math.ceil(other + hits * 0.05 + writes * 1.25 + u.output_tokens * 5);
}

type CapturedGeometry = {
  cameraAngle: SceneAnalysisRaw["composition"]["cameraAngle"];
  figures: { bodyFacing: SceneAnalysisRaw["figures"][number]["bodyFacing"]; headFacing: SceneAnalysisRaw["figures"][number]["headFacing"] }[];
};

/** Known rig directions of a pose render override the observed ones when the figure counts agree. */
export function mergeRenderGeometry<T extends Pick<SceneAnalysisRaw, "composition" | "figures">>(analysis: T, captured: CapturedGeometry | null | undefined): T {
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

/** The closest canvas aspect name for image dimensions, as the summary expects. */
export function aspectRatioOf(width: number, height: number): string {
  const aspects = [[1, 1], [3, 4], [4, 3], [9, 16], [16, 9]];
  return aspects.reduce((best, item) => {
    const error = ([w, h]: number[]) => Math.abs(Math.log((w / h) / (width / height)));
    return error(item) < error(best) ? item : best;
  }).join(":");
}
