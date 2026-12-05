import { DEFAULT_POSE, MAX_FIGURES, poseStateSchema, type PoseState } from "../../types/pose";
import { feedResultCamera } from "./camera-restore";
import type { CaptureCamera } from "./capture-snapshot";

/**
 * "작업실에서 이어하기" (QA-12): the owner's own generation, opened again in
 * the workroom. The server reads the stored input (generations.pose and
 * extra_prompt) and maps it to a scene with these pure functions; the
 * workroom applies it as one undoable change. Nothing here writes anything,
 * and the stored row is never changed: the scene is a parsed copy.
 */

/** What the workroom needs to rebuild a generation's scene. */
export type ResumeSnapshot = {
  /** Figures, aspect, lens, style, light … as stored. Characters the owner no longer has are unassigned. */
  pose: PoseState;
  extraPrompt: string;
  /** Applied to the live camera (cameraAccess.restore), never through pose.camera. */
  camera: CaptureCamera;
  /** Figures whose character was deleted, now left unassigned. */
  unassigned: number;
};

/** No workroom scene (a concept art row, a broken pose) / a scene the current workroom cannot edit (old rig, 3 figures). */
export type ResumeFailure = "SCENE_UNAVAILABLE" | "SCENE_UNSUPPORTED";

export type ResumeRow = { kind?: string | null; pose: unknown; extra_prompt?: string | null };

/** Character ids the stored pose refers to, for the server's ownership lookup. */
export function resumeCharacterIds(pose: unknown): string[] {
  const figures = pose && typeof pose === "object" ? (pose as { figures?: unknown }).figures : null;
  if (!Array.isArray(figures)) return [];
  const ids = figures.flatMap((figure) => {
    const id = figure && typeof figure === "object" ? (figure as { characterId?: unknown }).characterId : null;
    return typeof id === "string" && id ? [id] : [];
  });
  return [...new Set(ids)];
}

/**
 * The scene of a stored generation. `liveCharacterIds` are the owner's
 * characters that still exist; any other character id is dropped.
 *
 * Quality retries copy their source's pose and extra_prompt verbatim
 * (enqueue_quality_retry), so a retry row maps to the same scene as its root.
 */
export function resumeSnapshot(row: ResumeRow, liveCharacterIds: ReadonlySet<string>):
  { ok: true; snapshot: ResumeSnapshot } | { ok: false; code: ResumeFailure } {
  if ((row.kind ?? "pose") !== "pose") return { ok: false, code: "SCENE_UNAVAILABLE" };
  const raw = row.pose && typeof row.pose === "object" ? row.pose as Record<string, unknown> : null;
  // skinned-v2 rows kept one figure's bones at the top level; the workroom edits only the ultimate rig.
  if (raw && !("figures" in raw) && "bones" in raw) return { ok: false, code: "SCENE_UNSUPPORTED" };
  const parsed = poseStateSchema.safeParse(raw);
  // parsePoseState would turn this into DEFAULT_POSE, which is not the work's scene.
  if (!parsed.success) return { ok: false, code: "SCENE_UNAVAILABLE" };
  const stored = parsed.data;
  if (stored.figures.length > MAX_FIGURES || stored.figures.some((figure) => !figure.ultimateRigPose))
    return { ok: false, code: "SCENE_UNSUPPORTED" };

  let unassigned = 0;
  const figures = stored.figures.map((figure) => {
    if (!figure.characterId || liveCharacterIds.has(figure.characterId)) return figure;
    unassigned += 1;
    return { ...figure, characterId: null };
  });
  // mannequinColors describes the stored render; the next request sets it again.
  const { mannequinColors: _colors, ...scene } = stored;
  void _colors;
  return {
    ok: true,
    snapshot: {
      pose: { ...scene, modelId: DEFAULT_POSE.modelId, figures },
      extraPrompt: row.extra_prompt ?? "",
      // Rows before QA-01 hold the editor's untouched default camera; that
      // opens as the default framing, like a public result (QA-03).
      camera: feedResultCamera(stored.camera),
      unassigned,
    },
  };
}

/**
 * The workroom's next scene. pose.camera stays the current one: the view goes
 * to the live camera through restore(), and changing pose.camera would move
 * only the OrbitControls target (and again on undo).
 */
export function resumedPose(current: PoseState, snapshot: ResumeSnapshot): PoseState {
  return { ...structuredClone(snapshot.pose), camera: current.camera };
}

/** JSON with sorted keys, so parsed and hand-written scenes compare equal. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, (item as Record<string, unknown>)[key]]))
    : item);
}

/** A scene without the parts that do not make it "the user's work". */
function comparable(pose: PoseState) {
  // pose.camera is not the live view (OrbitControls never writes it back),
  // characters are filled in automatically, and mannequinColors is per request.
  const { camera: _camera, mannequinColors: _colors, ...rest } = pose;
  void _camera; void _colors;
  return { ...rest, figures: pose.figures.map((figure) => ({ ...figure, characterId: null })) };
}

/**
 * Whether replacing the workroom's scene would throw away the user's work, so
 * opening a generation asks first. The workroom keeps the last scene in
 * localStorage (lib/pose/storage.ts); anything other than the default scene
 * or a typed extra instruction counts as edited.
 */
export function isSceneEdited(pose: PoseState, extraPrompt: string): boolean {
  if (extraPrompt.trim()) return true;
  return canonical(comparable(pose)) !== canonical(comparable(DEFAULT_POSE));
}

/** Toast text for a failed open (status and the route's code). */
export function resumeErrorMessage(status: number, code?: string | null): string {
  if (code === "SCENE_UNSUPPORTED") return "예전 방식으로 만든 작품이라 작업실에서 열 수 없어요.";
  if (code === "SCENE_UNAVAILABLE") return "이 작품에는 작업실에서 열 장면이 없어요.";
  if (status === 401) return "로그인 후 내 작품을 작업실에서 열 수 있어요.";
  if (status === 404) return "작품을 찾지 못했어요. 삭제되었을 수 있어요.";
  return "작품의 장면을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.";
}
