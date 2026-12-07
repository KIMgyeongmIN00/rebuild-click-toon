// Server only. Extract geometry without persistent identifiers or user instructions.
import { cameraAngle, figureGeometry } from "@/lib/generation/scene-facing";
import { describeUltimatePose } from "@/lib/pose/ultimate-rig-semantic-pose";
import { describeFigureFraming, type FigureFraming } from "@/lib/providers/figure-layout";
import type { PromptFigure } from "@/lib/providers/prompt";
import {
  SCENE_ANALYSIS_VERSION, sceneAnalysisRawSchema,
  type Facing, type SceneAnalysisRaw,
} from "@/lib/providers/scene-analysis";
import { CANVAS_SIZES, type CanvasAspect, type Figure, type PoseState } from "@/types/pose";

type Shot = SceneAnalysisRaw["composition"]["shot"];
type Angle = SceneAnalysisRaw["composition"]["cameraAngle"];
type VisualFigure = {
  bodyFacing: Facing;
  headFacing: Facing;
  placement: string;
  crop: string;
  headNote: string;
};
type VisualRelation = Pick<SceneAnalysisRaw["relations"][number], "figures" | "contact" | "distance">;
export type VisualScene = {
  aspect: CanvasAspect | null;
  shot: Shot | null;
  cameraAngle: Angle;
  pose: string[];
  figures: VisualFigure[];
  relations: VisualRelation[];
};

// Store and send only terms from the geometry vocabulary, even when the model
// returns arbitrary names, instructions or text copied from the picture.
const POSE_TAGS = [
  "standing", "sitting", "kneeling", "crouching", "lying down", "walking", "running",
  "jumping", "leaning", "arms raised", "arms extended", "arms crossed",
];
const PLACEMENTS = ["left", "center", "right"];
const DEPTHS = ["foreground", "middle depth", "background"];
const HEAD_NOTES = ["head turned over shoulder"];
const PARTS = ["head", "chest", "torso", "hips", "arms", "hands", "legs", "knees", "feet", "arm", "hand", "leg", "knee", "foot"];
const LIMBS = new Set(PARTS.flatMap((part) => ["", "left ", "right ", "both "].flatMap((side) =>
  ["", " outside frame", " occluded"].map((where) => side + part + where))));
const terms = (text: string) => text.toLowerCase().split(/[,;]/).map((value) => value.trim());
const known = (text: string, allowed: string[]) => allowed.filter((word) => terms(text).includes(word));
const knownLimbs = (parts: string[]) => [...new Set(parts.flatMap(terms).filter((part) => LIMBS.has(part)))].sort().slice(0, 4);
const aspectName = (aspect?: string | null): CanvasAspect | null =>
  aspect && Object.hasOwn(CANVAS_SIZES, aspect) ? aspect as CanvasAspect : null;

export function parseVisualAnalysis(raw: unknown): SceneAnalysisRaw | null {
  const parsed = sceneAnalysisRawSchema.safeParse(raw);
  if (!parsed.success) return null;
  const data = parsed.data;
  const figures = data.figures.toSorted((a, b) => a.figure - b.figure);
  if (figures.some((figure, i) => figure.figure !== i + 1)) return null;
  const pairs = new Set<string>();
  const relations: SceneAnalysisRaw["relations"] = [];
  for (const relation of data.relations) {
    const [a, b] = relation.figures.toSorted((x, y) => x - y);
    const key = `${a}:${b}`;
    if (a === b || b > figures.length || pairs.has(key)) return null;
    pairs.add(key);
    relations.push({ figures: [a, b], contact: relation.contact, distance: relation.distance, note: "" });
  }
  return {
    version: SCENE_ANALYSIS_VERSION,
    figures: figures.map((figure) => ({
      figure: figure.figure,
      bodyFacing: figure.bodyFacing,
      headFacing: figure.headFacing,
      headNote: known(figure.headNote, HEAD_NOTES).join("; "),
      visibleLimbs: knownLimbs(figure.visibleLimbs),
      hiddenLimbs: knownLimbs(figure.hiddenLimbs),
      screenPosition: [
        known(figure.screenPosition, PLACEMENTS)[0],
        known(figure.screenPosition, DEPTHS)[0],
      ].filter(Boolean).join("; "),
      gaze: "",
    })),
    relations: relations.sort((a, b) => a.figures[0] - b.figures[0] || a.figures[1] - b.figures[1]),
    composition: {
      shot: data.composition.shot,
      cameraAngle: data.composition.cameraAngle,
      notes: known(data.composition.notes, POSE_TAGS).join("; "),
    },
    color: { tone: "", palette: [], light: "" },
    sketch: { lineWeight: "medium", linework: "" },
    background: "",
    avoid: [],
    uncertain: [],
  };
}

export function visualSceneOfAnalysis(analysis: SceneAnalysisRaw, aspect?: string | null): VisualScene {
  return {
    aspect: aspectName(aspect),
    shot: analysis.composition.shot,
    cameraAngle: analysis.composition.cameraAngle,
    pose: known(analysis.composition.notes, POSE_TAGS),
    figures: analysis.figures.map((figure) => ({
      bodyFacing: figure.bodyFacing,
      headFacing: figure.headFacing,
      placement: figure.screenPosition || "unknown",
      crop: figure.hiddenLimbs.filter((part) => part.endsWith(" outside frame")).join(", ") ||
        (analysis.composition.shot === "full_body" ? "none" : "unknown"),
      headNote: figure.headNote,
    })),
    relations: analysis.relations,
  };
}

/** The same fixed labels and vocabulary for retrieved images and live captures. */
export function formatSceneSummary(scene: VisualScene): string {
  const words = (value: string | null) => value === null || value === "unclear" ? "unknown" : value.replaceAll("_", " ");
  const pose = [...new Set([...scene.pose, ...scene.figures.map((figure) => figure.headNote).filter(Boolean)])];
  const lines = [
    `Pose: ${pose.join("; ") || "unknown"}`,
    `Composition: ${scene.aspect ?? "unknown"}; ${words(scene.shot)}; ${scene.figures.map((figure) => figure.placement).join(" / ")}`,
    `Camera: ${words(scene.cameraAngle)}`,
    `Figure count: ${scene.figures.length}`,
  ];
  for (const [i, figure] of scene.figures.entries()) {
    lines.push(
      `Figure ${i + 1} placement: ${figure.placement}`,
      `Figure ${i + 1} crop: ${figure.crop}`,
      `Figure ${i + 1} body direction: ${words(figure.bodyFacing)}`,
      `Figure ${i + 1} head direction: ${words(figure.headFacing)}`,
    );
  }
  const relations = scene.relations.map((r) => `${r.figures.join(" and ")}: ${r.contact}, ${r.distance}`);
  lines.push(`Figure relations: ${relations.join("; ") || (scene.figures.length === 1 ? "none" : "unknown")}`);
  return lines.join("\n");
}

export function sceneSummary({ analysis, aspect }: { analysis: SceneAnalysisRaw; aspect?: string | null }): string {
  // Parse at the boundary as a safeguard against untrusted string fields.
  const checked = parseVisualAnalysis(analysis);
  if (!checked) throw new Error("invalid visual analysis");
  return formatSceneSummary(visualSceneOfAnalysis(checked, aspect));
}

const CAPTURE_SHOT: Record<string, Shot> = {
  "FULL BODY": "full_body", "KNEES-UP": "knees_up", "WAIST-UP": "waist_up",
  "CHEST-UP": "chest_up", "HEAD-ONLY": "close_up",
};

function fromCaptureFraming(framing: FigureFraming | null): { shot: Shot | null; crop: string } {
  const shot = framing?.shot ? CAPTURE_SHOT[framing.shot] ?? null : null;
  if (!framing?.outside.length) return { shot, crop: shot === "full_body" ? "none" : "unknown" };
  const parts = framing.outside.toSorted().map((part) => `${part} outside frame`);
  if (framing.edges.length) parts.push(`${framing.edges.toSorted().join(", ")} edge`);
  return { shot, crop: parts.join(", ") };
}

function rigPoseTags(figure: Figure): string[] {
  if (!figure.ultimateRigPose) return [];
  const { limbs } = describeUltimatePose(figure.ultimateRigPose);
  const tags: string[] = [];
  if (Math.abs(figure.position[1]) < 0.1 && [limbs.hip_l, limbs.hip_r, limbs.knee_l, limbs.knee_r].every((limb) => limb && limb[1] < -0.9)) {
    tags.push("standing");
  }
  if (limbs.shoulder_l && limbs.shoulder_r) {
    if ([limbs.shoulder_l, limbs.shoulder_r].every((limb) => limb[1] > 0.45)) tags.push("arms raised");
    if (limbs.shoulder_l[0] > 0.85 && limbs.shoulder_r[0] < -0.85) tags.push("arms extended");
  }
  return tags;
}

/** Query geometry comes only from the capture and rig. No additional vision call. */
export function captureVisualScene(input: { pose: PoseState; figures: PromptFigure[] }): VisualScene | null {
  const placed = input.pose.figures.filter((figure) => figure.characterId);
  if (!placed.length || placed.length !== input.figures.length) return null;
  const poseTags = new Set<string>();
  const shots: Shot[] = [];
  const figures = placed.map((figure, i) => {
    for (const tag of rigPoseTags(figure)) poseTags.add(tag);
    const geometry = figureGeometry(figure, input.pose.camera);
    const bodyFacing = geometry.body.source === "rig" ? geometry.body.facing : "unclear";
    const headFacing = geometry.head.source === "rig" ? geometry.head.facing : "unclear";
    const headNote = bodyFacing.startsWith("back") && headFacing !== "unclear" && !headFacing.startsWith("back")
      ? "head turned over shoulder" : "";
    const { descriptor, landmarks } = input.figures[i];
    const position = descriptor.match(/^(?:on|in) the (LEFT|CENTER|RIGHT)/)?.[1].toLowerCase();
    const depth = descriptor.includes("nearer to the camera") ? "foreground"
      : descriptor.includes("farther from the camera") ? "background"
      : descriptor.includes("at the middle depth") ? "middle depth" : "";
    const { shot, crop } = fromCaptureFraming(describeFigureFraming(landmarks));
    if (shot) shots.push(shot);
    return { bodyFacing, headFacing, headNote, placement: [position, depth].filter(Boolean).join("; ") || "unknown", crop };
  });
  const positionRank = (figure: VisualFigure) => PLACEMENTS.indexOf(figure.placement.split("; ")[0]);
  figures.sort((a, b) => positionRank(a) - positionRank(b) || DEPTHS.indexOf(a.placement.split("; ")[1]) - DEPTHS.indexOf(b.placement.split("; ")[1]));
  return {
    aspect: input.pose.aspect ?? "3:4",
    shot: shots.length === figures.length ? shots.every((shot) => shot === shots[0]) ? shots[0] : "mixed" : null,
    cameraAngle: cameraAngle(input.pose.camera).angle,
    pose: POSE_TAGS.filter((tag) => poseTags.has(tag)),
    figures,
    relations: [],
  };
}

/** Keep the strict v1 shape for in-context examples and include only vetted geometry. */
export function visualAnalysisExample(analysis: SceneAnalysisRaw): SceneAnalysisRaw {
  return analysis;
}

export type VisualAnalysisExample = SceneAnalysisRaw;
