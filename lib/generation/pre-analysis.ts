// Server only. Pre-generation scene analysis (QA-02): one structured-output call
// that reads the pose render and the server's own scene data and returns
// drawing directions (lib/providers/scene-analysis.ts). It never decides what
// the server already fixed, and it never fails a generation: every problem
// ends in a recorded outcome and the image is generated without it.
import OpenAI from "openai";
import type { PoseState } from "@/types/pose";
import { PAINT_STYLES } from "@/lib/pose/paint-styles";
import { describeUltimatePose } from "@/lib/pose/ultimate-rig-semantic-pose";
import { ANALYSIS_MODEL_DEFAULT } from "@/lib/providers/models";
import { shadingFor, type PromptFigure, styleDirectionOf } from "@/lib/providers/prompt";
import type { VisualAnalysisExample } from "@/lib/rag/scene";
import { describeFigureFraming } from "@/lib/providers/figure-layout";
import { trackOpenAICall } from "@/lib/server/ai-call-tracking";
import type { ModelCallContext } from "@/lib/providers/types";
import {
  SCENE_ANALYSIS_JSON_SCHEMA, SCENE_ANALYSIS_VERSION, sceneAnalysisRawSchema,
  type SceneAnalysis, type SceneAnalysisRaw, type SceneFacing,
} from "@/lib/providers/scene-analysis";
import { cameraAngle, facingConflicts, figureGeometry, type FigureGeometry } from "@/lib/generation/scene-facing";

export const PRE_ANALYSIS_TIMEOUT_MS = 20_000;

/**
 * off: no block, the prompt is the usual one. facing: the server-computed
 * body/head facing and camera-angle block only, no model call. full: the
 * analysis call (its checked JSON includes the same facing).
 */
export type PreAnalysisMode = "off" | "facing" | "full";

/**
 * PRE_ANALYSIS_MODE (off|facing|full) wins; otherwise the older
 * PRE_ANALYSIS_ENABLED="true" means full. Anything else is off (production sets PRE_ANALYSIS_MODE=full in wrangler vars).
 */
export function preAnalysisMode(env: Record<string, string | undefined> = process.env): PreAnalysisMode {
  const mode = env.PRE_ANALYSIS_MODE?.trim().toLowerCase();
  if (mode === "off" || mode === "facing" || mode === "full") return mode;
  return env.PRE_ANALYSIS_ENABLED === "true" ? "full" : "off";
}

/** True when the analysis call runs (mode full). */
export function preAnalysisEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return preAnalysisMode(env) === "full";
}

/** OPENAI_ANALYSIS_MODEL, else the photo pose model (app/api/reference-pose), else its default. */
export function preAnalysisModel(env: Record<string, string | undefined> = process.env): string {
  return env.OPENAI_ANALYSIS_MODEL || env.OPENAI_POSE_MODEL || ANALYSIS_MODEL_DEFAULT;
}

export type AnalysisUsage = { inputTokens: number | null; outputTokens: number | null; reasoningTokens: number | null; totalTokens: number | null };

/** One model call. Stubbed in tests; the default is the OpenAI Responses API. */
export type AnalysisCall = (request: ModelCallContext & {
  model: string;
  instructions: string;
  text: string;
  image: { buffer: Buffer; mime: string };
  signal: AbortSignal;
  exampleCount?: number;
}) => Promise<{ outputText: string; usage: AnalysisUsage | null; requestId: string | null }>;

const count = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null);

export const openAIAnalysisCall: AnalysisCall = async ({ model, instructions, text, image, signal, generationId, traceId, writeEvent, exampleCount }) => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY missing");
  const client = new OpenAI({ apiKey, maxRetries: 0 });
  const request = () => client.responses.create({
    model,
    store: false,
    reasoning: { effort: "low" },
    instructions,
    input: [{
      role: "user",
      content: [
        { type: "input_text", text },
        { type: "input_image", image_url: `data:${image.mime};base64,${image.buffer.toString("base64")}`, detail: "high" },
      ],
    }],
    text: { format: { type: "json_schema", name: "scene_analysis_v1", strict: true, schema: SCENE_ANALYSIS_JSON_SCHEMA as unknown as Record<string, unknown> } },
  }, { signal, timeout: PRE_ANALYSIS_TIMEOUT_MS, maxRetries: 0 });
  const response = generationId || writeEvent
    ? await trackOpenAICall({
      operation: "scene_analysis",
      model,
      generationId,
      traceId,
      writeEvent,
      input: { texts: [instructions, text], images: [{ role: "pose_render", bytes: image.buffer.length }], exampleCount },
    }, request)
    : await request();
  const usage = response.usage;
  return {
    outputText: response.output_text,
    usage: usage ? {
      inputTokens: count(usage.input_tokens),
      outputTokens: count(usage.output_tokens),
      reasoningTokens: count(usage.output_tokens_details?.reasoning_tokens),
      totalTokens: count(usage.total_tokens),
    } : null,
    requestId: response._request_id ?? response.id ?? null,
  };
};

/** "facing": mode facing, no call. The others belong to mode full ("disabled" = mode off). */
export type PreAnalysisOutcome = "ok" | "disabled" | "facing" | "timeout" | "invalid" | "error";

/** What is logged and returned with the run; never holds the analysis text itself. */
export type PreAnalysisRecord = {
  version: typeof SCENE_ANALYSIS_VERSION;
  mode: PreAnalysisMode;
  outcome: PreAnalysisOutcome;
  /** True when the prompt carries the facing-only block (mode facing, or full after a failed analysis). */
  facingBlock: boolean;
  model: string | null;
  durationMs: number;
  usage: AnalysisUsage | null;
  requestId: string | null;
  /** Why the analysis was not used (outcome other than ok/disabled). */
  reason?: string;
  /** Places where the server's rig geometry overrode the model, e.g. "figure 1 body: back over front". */
  overrides: string[];
};

export type PreAnalysisInput = {
  pose: PoseState;
  /** Mapped figures in server order, as passed to buildPrompt. */
  figures: PromptFigure[];
  /** Character names, [IMAGE 1..N] order. */
  characterNames: string[];
  poseRenderImage: { buffer: Buffer; mime: string };
  extraPrompt?: string;
};

/** Figures in the same order as buildPromptFigures (characterId set), with their geometry. */
function sceneFigures(input: PreAnalysisInput) {
  const placed = input.pose.figures.filter((f) => f.characterId);
  return input.figures.map((pf, i) => {
    const figure = placed[i];
    return { pf, figure, geometry: figure ? figureGeometry(figure, input.pose.camera) : null };
  });
}

export const ANALYSIS_INSTRUCTIONS = [
  "You prepare drawing directions for an image model that will redraw a 3D mannequin render as illustrated characters.",
  "The attached image is the POSE RENDER: plain mannequins on a studio floor. Read it together with the SERVER SCENE DATA, which is exact and fixed.",
  "Most important: for each figure, say which way the BODY (chest) and the HEAD face relative to the camera. A mannequin has no face, so tell front from back by the rig data below, the shoulder blades and buttocks, which way the knees and toes point, and where the hands are. When the server gives a facing computed from the rig, it is ground truth: repeat it unless the image plainly shows otherwise, and then list the doubt under uncertain.",
  "Facing labels: front = chest toward the camera; back = chest away from the camera; profile = side view; 3q = three-quarter. 'to_image_left/right' is the side of the picture the chest or face points to.",
  "Report figures with the server's figure numbers, exactly once each. Do not add, drop or merge figures. Do not choose characters, style, crop or background type: they are fixed. Describe only what the render shows and how to draw it in the chosen style.",
  "Keep every text short (a phrase, not a paragraph). Use English. Never describe the mannequin's material, grid floor or studio look as something to draw.",
  "color and sketch: suggest tone, palette, light and linework that fit the chosen style and the characters; respect the style's shading level exactly (for 'none', no shading words at all).",
  "avoid: concrete mistakes to prevent, e.g. 'drawing the face on a back-facing figure', 'mirroring left and right'. uncertain: what you could not tell.",
].join("\n");

/** The user text of the analysis call: fixed scene data, computed hints and the user's direction. */
export function analysisPromptText(input: PreAnalysisInput): string {
  const shading = shadingFor(input.pose);
  const { pose } = input;
  const style = pose.style ? PAINT_STYLES[pose.style] : null;
  const cam = cameraAngle(pose.camera);
  const figures = sceneFigures(input).map(({ pf, figure, geometry }, i) => {
    const framing = describeFigureFraming(pf.landmarks);
    const rig = figure?.ultimateRigPose ? describeUltimatePose(figure.ultimateRigPose) : null;
    return {
      figure: i + 1,
      character: input.characterNames[pf.characterIndex] ?? null,
      screenPosition: pf.descriptor,
      mannequinColor: pf.color ?? null,
      crop: framing ? { shot: framing.shot, insideFrame: framing.inside, outsideFrame: framing.outside } : null,
      landmarks: pf.landmarks ?? null,
      facingFromRig: geometry ? {
        body: geometry.body.facing, bodyYawDegrees: geometry.body.yawDegrees,
        head: geometry.head.facing, headYawDegrees: geometry.head.yawDegrees,
        source: geometry.body.source === "rig" ? "computed from rig joints and the capture camera (ground truth)" : "figure turn only, no joint data (a hint)",
      } : null,
      turnDegrees: figure ? Math.round(figure.rotationY * 180 / Math.PI) : null,
      // Figure-frame bone directions [subject's left, up, forward] and non-zero angle controls.
      rig: rig ? { limbs: rig.limbs, angles: rig.angles } : null,
    };
  });
  const scene = {
    aspect: pose.aspect,
    camera: { ...pose.camera, angle: cam.angle, pitchDegrees: cam.pitchDegrees },
    lensDistortion: pose.distortion.type === "none" ? null : pose.distortion,
    style: style ? { id: pose.style, tone: style.tone, direction: styleDirectionOf(pose), shading } : { id: null, tone: pose.renderMode === "sketch" ? "line" : "color", shading },
    background: pose.background ?? "auto",
    light: pose.light2d,
    figureCount: figures.length,
    figures,
  };
  return [
    "SERVER SCENE DATA (fixed):",
    JSON.stringify(scene),
    input.extraPrompt ? `USER'S ADDITIONAL DIRECTION (apply only where it does not change the fixed data): ${JSON.stringify(input.extraPrompt.slice(0, 1000))}` : "USER'S ADDITIONAL DIRECTION: none",
    `Return version ${SCENE_ANALYSIS_VERSION} JSON.`,
  ].join("\n");
}

// Prompt text must not carry image labels, line breaks or control characters from the model.
const clean = (value: string) => value.replace(/\[IMAGE[^\]]*\]/gi, "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
const cleanList = (items: string[]) => items.map(clean).filter(Boolean);

export type ValidationResult = { ok: true; analysis: SceneAnalysis; overrides: string[] } | { ok: false; reason: string };

/**
 * Checks the model's JSON against the contract and the server's scene, then
 * merges: figure order and count come from the server, rig facing overrides the
 * model where they disagree on front versus back, and a captured crop replaces
 * the model's shot.
 */
export function validateSceneAnalysis(raw: unknown, input: PreAnalysisInput): ValidationResult {
  const parsed = sceneAnalysisRawSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: `schema: ${parsed.error.issues[0]?.path.join(".") ?? "?"} ${parsed.error.issues[0]?.message ?? ""}`.slice(0, 200) };
  const data: SceneAnalysisRaw = parsed.data;
  const scene = sceneFigures(input);
  const n = scene.length;
  const numbers = data.figures.map((f) => f.figure).sort((a, b) => a - b);
  if (numbers.length !== n || numbers.some((value, i) => value !== i + 1)) {
    return { ok: false, reason: `figure mapping: expected 1..${n}, got [${numbers.join(",")}]` };
  }
  const overrides: string[] = [];
  const byNumber = new Map(data.figures.map((f) => [f.figure, f]));
  const figures = scene.map(({ geometry }, i) => {
    const f = byNumber.get(i + 1)!;
    let bodyFacing = f.bodyFacing;
    let headFacing = f.headFacing;
    if (geometry?.body.source === "rig") {
      // Rig geometry is exact; only a facing the rig cannot tell (lying, bent) stays with the model.
      const settle = (part: "body" | "head", model: typeof bodyFacing, rig: FigureGeometry["body"]) => {
        if (rig.facing === "unclear") return model;
        if (rig.facing !== model) overrides.push(`figure ${i + 1} ${part}: ${rig.facing} over ${model}${facingConflicts(rig.facing, model) ? " (front/back conflict)" : ""}`);
        return rig.facing;
      };
      bodyFacing = settle("body", bodyFacing, geometry.body);
      headFacing = settle("head", headFacing, geometry.head);
    }
    return {
      bodyFacing, headFacing,
      headNote: clean(f.headNote),
      visibleLimbs: cleanList(f.visibleLimbs),
      hiddenLimbs: cleanList(f.hiddenLimbs),
      gaze: clean(f.gaze),
    };
  });
  const relations = data.relations.flatMap((r) => {
    const [a, b] = r.figures;
    if (a === b || a < 1 || b < 1 || a > n || b > n) return [];
    return [{ figures: [a, b] as [number, number], contact: r.contact, distance: r.distance, note: clean(r.note) }];
  });
  // A captured crop is fixed by the FRAMING block; the camera angle by the snapshot.
  const captured = scene.some(({ pf }) => describeFigureFraming(pf.landmarks));
  const cam = cameraAngle(input.pose.camera);
  if (data.composition.cameraAngle !== cam.angle) overrides.push(`camera angle: ${cam.angle} over ${data.composition.cameraAngle}`);
  return {
    ok: true,
    overrides,
    analysis: {
      version: SCENE_ANALYSIS_VERSION,
      figures,
      relations,
      composition: { shot: captured ? null : data.composition.shot, cameraAngle: cam.angle, notes: clean(data.composition.notes) },
      color: { tone: clean(data.color.tone), palette: cleanList(data.color.palette), light: clean(data.color.light) },
      sketch: { lineWeight: data.sketch.lineWeight, linework: clean(data.sketch.linework) },
      background: clean(data.background),
      avoid: cleanList(data.avoid),
      uncertain: cleanList(data.uncertain),
    },
  };
}

/**
 * The server's own facing block: body/head facing of every figure with rig
 * joints, and the camera height. Null when no figure has rig joints (old
 * requests): a turn-only guess is not stated as exact.
 */
export function computeSceneFacing(input: PreAnalysisInput): SceneFacing | null {
  const figures = sceneFigures(input).map(({ geometry }) =>
    geometry?.body.source === "rig" && (geometry.body.facing !== "unclear" || geometry.head.facing !== "unclear")
      ? { bodyFacing: geometry.body.facing, headFacing: geometry.head.facing }
      : null);
  if (!figures.some(Boolean)) return null;
  return { figures, cameraAngle: cameraAngle(input.pose.camera).angle };
}

export type PreAnalysisResult = { analysis: SceneAnalysis | null; facing: SceneFacing | null; record: PreAnalysisRecord };

/**
 * Prepares the optional prompt block for the mode (PRE_ANALYSIS_MODE). off: no
 * block. facing: the server-computed facing block, no call. full: the analysis
 * call; when it fails the facing block is used instead. Never throws: a timeout,
 * an API error or a JSON that fails validation returns no analysis and a
 * recorded reason.
 */
export async function runPreAnalysis(
  input: PreAnalysisInput,
  options: ModelCallContext & { mode?: PreAnalysisMode; enabled?: boolean; call?: AnalysisCall; model?: string; timeoutMs?: number; examples?: VisualAnalysisExample[] } = {},
): Promise<PreAnalysisResult> {
  const mode: PreAnalysisMode = options.mode ?? (options.enabled === undefined ? preAnalysisMode() : options.enabled ? "full" : "off");
  const base = { version: SCENE_ANALYSIS_VERSION, mode, usage: null, requestId: null, overrides: [] as string[] };
  if (mode === "off") {
    return { analysis: null, facing: null, record: { ...base, outcome: "disabled", facingBlock: false, model: null, durationMs: 0 } };
  }
  if (mode === "facing") {
    const facing = computeSceneFacing(input);
    return { analysis: null, facing, record: { ...base, outcome: "facing", facingBlock: Boolean(facing), model: null, durationMs: 0 } };
  }
  const model = options.model ?? preAnalysisModel();
  const timeoutMs = options.timeoutMs ?? PRE_ANALYSIS_TIMEOUT_MS;
  const startedAt = Date.now();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("pre-analysis timeout"));
    }, timeoutMs);
  });
  let usage: AnalysisUsage | null = null;
  let requestId: string | null = null;
  const done = (outcome: PreAnalysisOutcome, extra: Partial<PreAnalysisRecord> = {}): PreAnalysisRecord =>
    ({ ...base, outcome, facingBlock: false, model, durationMs: Date.now() - startedAt, usage, requestId, ...extra });
  // A failed analysis still leaves the exact rig facing to the prompt.
  const fallback = (outcome: PreAnalysisOutcome, reason: string): PreAnalysisResult => {
    const facing = computeSceneFacing(input);
    return { analysis: null, facing, record: done(outcome, { reason, facingBlock: Boolean(facing) }) };
  };
  try {
    const answer = await Promise.race([
      (options.call ?? openAIAnalysisCall)({
        model,
        instructions: ANALYSIS_INSTRUCTIONS,
        text: options.examples?.length
          ? analysisPromptText(input) + "\nGEOMETRY EXAMPLES (JSON):\n" + JSON.stringify(options.examples)
            + "\nUse these examples to understand the response structure. Obtain the scene values from the current pose render and server scene data."
          : analysisPromptText(input),
        image: input.poseRenderImage,
        signal: controller.signal,
        generationId: options.generationId,
        traceId: options.traceId,
        writeEvent: options.writeEvent,
        exampleCount: options.examples?.length ?? 0,
      }),
      timedOut,
    ]);
    usage = answer.usage;
    requestId = answer.requestId;
    let json: unknown;
    try {
      json = JSON.parse(answer.outputText);
    } catch {
      return fallback("invalid", "not JSON");
    }
    const checked = validateSceneAnalysis(json, input);
    if (!checked.ok) return fallback("invalid", checked.reason);
    return { analysis: checked.analysis, facing: null, record: done("ok", { overrides: checked.overrides }) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const timeout = controller.signal.aborted || /timeout|timed out|abort/i.test(message);
    return fallback(timeout ? "timeout" : "error", message.slice(0, 200));
  } finally {
    clearTimeout(timer);
  }
}
