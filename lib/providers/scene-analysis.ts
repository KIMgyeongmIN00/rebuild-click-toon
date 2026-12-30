// Contract of the pre-generation scene analysis (QA-02, version 1) and its
// prompt block. The analysis model fills SceneAnalysisRaw; the server checks it
// (lib/generation/pre-analysis.ts) and passes a SceneAnalysis to buildPrompt.
// Fields the server already knows (figure count, character mapping, camera,
// style, background choice, crop) are never taken from the model.
import { z } from "zod";

/** Facing as the camera sees it. "image left/right" is the side of the picture the chest or face points to. */
export const FACING_VALUES = [
  "front",
  "front_3q_to_image_left",
  "front_3q_to_image_right",
  "profile_to_image_left",
  "profile_to_image_right",
  "back_3q_to_image_left",
  "back_3q_to_image_right",
  "back",
  "unclear",
] as const;
export type Facing = (typeof FACING_VALUES)[number];

export const SCENE_ANALYSIS_VERSION = 1 as const;

const text = (max: number) => z.string().max(max);
const list = (max: number) => z.array(text(160)).max(max);

export const SHOT_VALUES = ["full_body", "knees_up", "waist_up", "chest_up", "close_up", "mixed"] as const;
export const CAMERA_ANGLE_VALUES = ["high", "eye_level", "low"] as const;
export const LINE_WEIGHT_VALUES = ["thin", "medium", "bold"] as const;

/** What the model must return. Strict: every key required, nothing extra. */
export const sceneAnalysisRawSchema = z.object({
  version: z.literal(SCENE_ANALYSIS_VERSION),
  figures: z.array(z.object({
    figure: z.number().int().min(1),
    bodyFacing: z.enum(FACING_VALUES),
    headFacing: z.enum(FACING_VALUES),
    headNote: text(160),
    visibleLimbs: list(8),
    hiddenLimbs: list(8),
    screenPosition: text(160),
    gaze: text(160),
  }).strict()).min(1).max(3),
  relations: z.array(z.object({
    figures: z.array(z.number().int().min(1)).length(2),
    contact: z.enum(["none", "touching", "overlapping", "unknown"]),
    distance: z.enum(["close", "medium", "far", "unknown"]),
    note: text(200),
  }).strict()).max(3),
  composition: z.object({
    shot: z.enum(SHOT_VALUES),
    cameraAngle: z.enum(CAMERA_ANGLE_VALUES),
    notes: text(240),
  }).strict(),
  color: z.object({ tone: text(160), palette: list(6), light: text(200) }).strict(),
  sketch: z.object({ lineWeight: z.enum(LINE_WEIGHT_VALUES), linework: text(200) }).strict(),
  background: text(240),
  avoid: list(6),
  uncertain: list(6),
}).strict();
export type SceneAnalysisRaw = z.infer<typeof sceneAnalysisRawSchema>;

const strs = (maxItems: number) => ({ type: "array", maxItems, items: { type: "string" } });
const facing = { type: "string", enum: [...FACING_VALUES] };
/** The same contract as a strict JSON schema for the Responses API (structured outputs). */
export const SCENE_ANALYSIS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["version", "figures", "relations", "composition", "color", "sketch", "background", "avoid", "uncertain"],
  properties: {
    version: { type: "integer", enum: [SCENE_ANALYSIS_VERSION] },
    figures: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["figure", "bodyFacing", "headFacing", "headNote", "visibleLimbs", "hiddenLimbs", "screenPosition", "gaze"],
        properties: {
          figure: { type: "integer" },
          bodyFacing: facing,
          headFacing: facing,
          headNote: { type: "string" },
          visibleLimbs: strs(8),
          hiddenLimbs: strs(8),
          screenPosition: { type: "string" },
          gaze: { type: "string" },
        },
      },
    },
    relations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["figures", "contact", "distance", "note"],
        properties: {
          figures: { type: "array", items: { type: "integer" } },
          contact: { type: "string", enum: ["none", "touching", "overlapping", "unknown"] },
          distance: { type: "string", enum: ["close", "medium", "far", "unknown"] },
          note: { type: "string" },
        },
      },
    },
    composition: {
      type: "object",
      additionalProperties: false,
      required: ["shot", "cameraAngle", "notes"],
      properties: {
        shot: { type: "string", enum: [...SHOT_VALUES] },
        cameraAngle: { type: "string", enum: [...CAMERA_ANGLE_VALUES] },
        notes: { type: "string" },
      },
    },
    color: {
      type: "object",
      additionalProperties: false,
      required: ["tone", "palette", "light"],
      properties: { tone: { type: "string" }, palette: strs(6), light: { type: "string" } },
    },
    sketch: {
      type: "object",
      additionalProperties: false,
      required: ["lineWeight", "linework"],
      properties: { lineWeight: { type: "string", enum: [...LINE_WEIGHT_VALUES] }, linework: { type: "string" } },
    },
    background: { type: "string" },
    avoid: strs(6),
    uncertain: strs(6),
  },
} as const;

/**
 * Checked analysis, in the server's figure order (the order of PromptFigure).
 * Facing already merged with the rig geometry; free text already cleaned.
 */
export type SceneAnalysis = {
  version: typeof SCENE_ANALYSIS_VERSION;
  figures: {
    bodyFacing: Facing;
    headFacing: Facing;
    headNote: string;
    visibleLimbs: string[];
    hiddenLimbs: string[];
    gaze: string;
  }[];
  relations: { figures: [number, number]; contact: string; distance: string; note: string }[];
  composition: { shot: (typeof SHOT_VALUES)[number] | null; cameraAngle: (typeof CAMERA_ANGLE_VALUES)[number]; notes: string };
  color: { tone: string; palette: string[]; light: string };
  sketch: { lineWeight: (typeof LINE_WEIGHT_VALUES)[number]; linework: string };
  background: string;
  avoid: string[];
  uncertain: string[];
};

const FACING_TEXT: Record<Facing, string> = {
  front: "facing the viewer (front view)",
  front_3q_to_image_left: "in a three-quarter front view, turned toward the left side of the image",
  front_3q_to_image_right: "in a three-quarter front view, turned toward the right side of the image",
  profile_to_image_left: "in side profile, facing the left side of the image",
  profile_to_image_right: "in side profile, facing the right side of the image",
  back_3q_to_image_left: "in a three-quarter BACK view, turned away from the viewer toward the left side of the image",
  back_3q_to_image_right: "in a three-quarter BACK view, turned away from the viewer toward the right side of the image",
  back: "seen from BEHIND (back view)",
  unclear: "",
};

const isBack = (f: Facing) => f === "back" || f.startsWith("back_");
const isFront = (f: Facing) => f === "front" || f.startsWith("front_");

/** Words a style without (or with its own) shading must not receive from the analysis. */
const SHADING_WORDS = /shad|gradient|highlight|rim ?light|chiaroscuro|volume|modell?ing/i;
/** Words a mono or line style must not receive. */
const COLOR_WORDS = /colou?r|hue|palette|saturat|tint|warm|cool|pastel|vivid|#[0-9a-f]{3,6}/i;

export type SceneAnalysisContext = {
  /** The label of each figure in server order, e.g. `the mannequin on the LEFT ("A")` or "the character". */
  labels: string[];
  poseNo: number;
  tone: "line" | "mono" | "color";
  shading: "full" | "minimal" | "none" | "own" | "sample";
  /** False when the user chose a plain white background: the analysis may not add scenery. */
  autoBackground: boolean;
  /** The chosen style's ART STYLE text; when it already sets the line weight the analysis does not. */
  styleDirection?: string;
};

const LINE_WEIGHT_WORDS = /\b(bold|thick|thin|fine|heavy|delicate)\b|line weight/i;

const keep = (items: string[], ctx: SceneAnalysisContext) =>
  items.filter((item) => item && (ctx.shading === "full" || !SHADING_WORDS.test(item)) && (ctx.tone === "color" || !COLOR_WORDS.test(item)));
const one = (value: string, ctx: SceneAnalysisContext) => keep([value], ctx)[0] ?? "";
const sentence = (value: string) => (/[.!?]$/.test(value) ? value : `${value}.`);

const ANGLE_TEXT: Record<(typeof CAMERA_ANGLE_VALUES)[number], string> = {
  high: "high angle (camera looking down)",
  eye_level: "eye-level camera",
  low: "low angle (camera looking up)",
};

/** Body and head direction phrases of one figure, shared by the analysis and the facing-only block. */
function facingParts(body: Facing, head: Facing): string[] {
  const parts: string[] = [];
  if (body !== "unclear") {
    parts.push(`body ${FACING_TEXT[body]}`);
    if (isBack(body)) parts.push("draw the back of the shoulders and outfit; the chest is turned away from the viewer");
  }
  if (head !== "unclear" && head !== body) parts.push(`head ${FACING_TEXT[head]}`);
  if (isBack(head)) parts.push("draw the back of the head; the face is NOT visible");
  else if (isBack(body) && !isBack(head) && head !== "unclear") parts.push(`the head turns to look ${isFront(head) ? "back toward the viewer" : "to the side"} over the shoulder`);
  return parts;
}

/**
 * Facing-only direction (PRE_ANALYSIS_MODE=facing): the body and head facing
 * the server computed from the rig joints and the capture camera, and the
 * camera height. No model call. A null entry is a figure without rig joints.
 */
export type SceneFacing = {
  figures: ({ bodyFacing: Facing; headFacing: Facing } | null)[];
  cameraAngle: (typeof CAMERA_ANGLE_VALUES)[number];
};

/** The BODY DIRECTION block of the facing-only mode, in the place of SCENE ANALYSIS. */
export function sceneFacingLines(facing: SceneFacing, ctx: { labels: string[]; poseNo: number }): string[] {
  const lines = [
    `BODY DIRECTION — computed exactly from the workshop's 3D rig and capture camera. Follow these body and head directions exactly; for everything else, [IMAGE ${ctx.poseNo}] and the rules above win:`,
  ];
  facing.figures.forEach((f, i) => {
    const who = ctx.labels[i];
    if (!who || !f) return;
    const parts = facingParts(f.bodyFacing, f.headFacing);
    if (parts.length) lines.push(`- ${who}: ${parts.join("; ")}.`);
  });
  lines.push(`Camera: ${ANGLE_TEXT[facing.cameraAngle]}.`);
  return lines;
}

/**
 * The SCENE ANALYSIS prompt block. It comes after the fixed directives and
 * never states figure count, mapping, crop, style or shading on its own: those
 * stay with the blocks above, which it explicitly defers to.
 */
export function sceneAnalysisLines(analysis: SceneAnalysis, ctx: SceneAnalysisContext): string[] {
  const lines = [
    `SCENE ANALYSIS (v${analysis.version}) — a reading of [IMAGE ${ctx.poseNo}] made before drawing. Follow its body and head directions exactly; for everything else, [IMAGE ${ctx.poseNo}] and the rules above win where they differ:`,
  ];
  analysis.figures.forEach((f, i) => {
    const who = ctx.labels[i];
    if (!who) return;
    const parts = facingParts(f.bodyFacing, f.headFacing);
    if (f.headNote) parts.push(f.headNote);
    if (f.visibleLimbs.length) parts.push(`visible: ${f.visibleLimbs.join(", ")}`);
    if (f.hiddenLimbs.length) parts.push(`hidden or behind the body: ${f.hiddenLimbs.join(", ")}`);
    // A face turned away has no gaze to describe (the model sometimes still writes "toward the viewer").
    if (f.gaze && !isBack(f.headFacing) && !/^(unclear|unknown|not visible|n\/a)\.?$/i.test(f.gaze)) parts.push(`gaze: ${f.gaze}`);
    if (parts.length) lines.push(`- ${who}: ${parts.join("; ")}.`);
  });
  for (const r of analysis.relations) {
    const a = ctx.labels[r.figures[0] - 1];
    const b = ctx.labels[r.figures[1] - 1];
    if (!a || !b) continue;
    const contact = r.contact === "unknown" ? "" : r.contact === "none" ? "not touching" : r.contact;
    const distance = r.distance === "unknown" ? "" : `${r.distance} together`;
    const said = [contact, distance, r.note].filter(Boolean).join(", ");
    if (said) lines.push(`- ${a} and ${b}: ${said}.`);
  }
  const shot = analysis.composition.shot ? `${analysis.composition.shot.replace(/_/g, " ")} shot, ` : "";
  const angle = ANGLE_TEXT[analysis.composition.cameraAngle];
  const notes = one(analysis.composition.notes, ctx);
  lines.push(`Composition: ${shot}${angle}${notes ? `; ${notes}` : ""}.`);
  if (ctx.tone === "color") {
    const color = [one(analysis.color.tone, ctx), keep(analysis.color.palette, ctx).join(", "), one(analysis.color.light, ctx)].filter(Boolean);
    if (color.length) lines.push(`Color: ${color.join("; ")}.`);
  } else if (ctx.tone === "mono") {
    const tone = one(analysis.color.tone, ctx);
    if (tone) lines.push(`Tone: ${sentence(tone)}`);
  }
  const linework = one(analysis.sketch.linework, ctx);
  const weightFixed = ctx.styleDirection ? LINE_WEIGHT_WORDS.test(ctx.styleDirection) : false;
  const sketch = [weightFixed ? "" : `${analysis.sketch.lineWeight} line weight`, weightFixed && linework && LINE_WEIGHT_WORDS.test(linework) ? "" : linework].filter(Boolean);
  if (sketch.length) lines.push(`Linework, within the ART STYLE above: ${sketch.join("; ")}.`);
  if (ctx.autoBackground) {
    const background = one(analysis.background, ctx);
    if (background) lines.push(`Background idea: ${sentence(background)}`);
  }
  const avoid = keep(analysis.avoid, ctx);
  if (avoid.length) lines.push(`Avoid: ${avoid.join("; ")}.`);
  if (analysis.uncertain.length) lines.push(`Uncertain in the analysis (follow [IMAGE ${ctx.poseNo}] there): ${analysis.uncertain.join("; ")}.`);
  return lines;
}
