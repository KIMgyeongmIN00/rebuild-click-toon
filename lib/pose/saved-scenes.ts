import { z } from "zod";
import { figureSchema, poseStateSchema } from "../../types/pose";
import { ultimateRigPoseSchema } from "./ultimate-rig";

/**
 * Poses saved from the workroom's save window (S03-c). Signed-in users keep
 * them in their account (/api/saved-poses); visitors keep them in this
 * browser until they sign in, when they move to the account. A save covers
 * the whole scene, the selected figure, or only the camera angle.
 */
const KEY = "clicktoon:saved-scenes:v1";
const LIMIT = 100;

const triple = z.tuple([z.number(), z.number(), z.number()]);
export const savedCameraSchema = z.object({ position: triple, target: triple, fov: z.number().min(5).max(120) });

const settingsSchema = poseStateSchema.pick({ aspect: true, light2d: true, renderMode: true, style: true, background: true, distortion: true });

export const VISIBILITIES = ["private", "composition", "with_image"] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const VISIBILITY_LABELS: Record<Visibility, string> = { private: "나만 보기", composition: "구도만 공개", with_image: "결과 그림과 함께 공개" };

export const savedSceneSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(40),
  tags: z.array(z.string().min(1).max(20)).max(8).default([]),
  createdAt: z.number(),
  // Account-only fields; browser saves are always private and loose.
  visibility: z.enum(VISIBILITIES).default("private"),
  collectionId: z.string().nullable().optional(),
  thumbUrl: z.string().nullable().optional(),
  resultGenerationId: z.string().nullable().optional(),
}).and(z.discriminatedUnion("scope", [
  // camera: the live view when the scene was saved (QA-03); older saves have none and keep the current view.
  z.object({ scope: z.literal("scene"), figures: z.array(figureSchema).min(1).max(2), settings: settingsSchema.optional(), camera: savedCameraSchema.optional() }),
  z.object({ scope: z.literal("figure"), pose: ultimateRigPoseSchema, height: z.number().default(0) }),
  z.object({ scope: z.literal("camera"), camera: savedCameraSchema }),
]));
export type SavedScene = z.infer<typeof savedSceneSchema>;
// Distributes over the scope union so each scope keeps its own fields.
export type SavedSceneInput = SavedScene extends infer T ? T extends unknown ? Omit<T, "id" | "createdAt" | "visibility" | "thumbUrl"> & { visibility?: Visibility } : never : never;

/** The scope-specific part kept in saved_poses.data. */
export function savedPayload(entry: SavedSceneInput | SavedScene): Record<string, unknown> {
  if (entry.scope === "scene") return { figures: entry.figures, ...(entry.settings ? { settings: entry.settings } : {}), ...(entry.camera ? { camera: entry.camera } : {}) };
  if (entry.scope === "figure") return { pose: entry.pose, height: entry.height };
  return { camera: entry.camera };
}

/** Clears this browser's saves, e.g. after they moved to the account. */
export function clearSavedScenes() {
  try { window.localStorage.removeItem(KEY); window.dispatchEvent(new Event("clicktoon:saved-scenes")); } catch { /* nothing stored */ }
}

export const SCOPE_LABELS: Record<SavedScene["scope"], string> = { scene: "장면 전체", figure: "선택 인물", camera: "카메라 각도" };

export function listSavedScenes(): SavedScene[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    // One damaged entry must not hide the rest.
    return raw.flatMap((item) => { const parsed = savedSceneSchema.safeParse(item); return parsed.success ? [parsed.data] : []; })
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

function writeAll(items: SavedScene[]) {
  window.localStorage.setItem(KEY, JSON.stringify(items.slice(0, LIMIT)));
  window.dispatchEvent(new Event("clicktoon:saved-scenes"));
}

/** Throws when the browser refuses storage (private mode, quota). */
export function addSavedScene(input: SavedSceneInput): SavedScene {
  const entry = savedSceneSchema.parse({ ...input, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, createdAt: Date.now() });
  writeAll([entry, ...listSavedScenes()]);
  return entry;
}

export function deleteSavedScene(id: string) {
  try { writeAll(listSavedScenes().filter((item) => item.id !== id)); } catch { /* nothing to remove from blocked storage */ }
}

/** Tags typed as "액션, 2인 #전투" become ["액션", "2인", "전투"]. */
export function parseTags(text: string): string[] {
  return [...new Set(text.split(/[,#\s]+/).map((tag) => tag.trim()).filter(Boolean).map((tag) => tag.slice(0, 20)))].slice(0, 8);
}
