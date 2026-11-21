import { z } from "zod";
import { figureSchema, poseStateSchema } from "../../types/pose";
import { ultimateRigPoseSchema } from "./ultimate-rig";

/**
 * Poses saved from the workroom's save window (S03-c), kept in this browser.
 * A save covers the whole scene, the selected figure, or only the camera.
 * There is no server copy yet, so "public" cannot be offered.
 */
const KEY = "clicktoon:saved-scenes:v1";
const LIMIT = 100;

const triple = z.tuple([z.number(), z.number(), z.number()]);
export const savedCameraSchema = z.object({ position: triple, target: triple, fov: z.number().min(5).max(120) });
export type SavedCamera = z.infer<typeof savedCameraSchema>;

const settingsSchema = poseStateSchema.pick({ aspect: true, light2d: true, renderMode: true, style: true, distortion: true });

export const savedSceneSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(40),
  tags: z.array(z.string().min(1).max(20)).max(8).default([]),
  createdAt: z.number(),
}).and(z.discriminatedUnion("scope", [
  z.object({ scope: z.literal("scene"), figures: z.array(figureSchema).min(1).max(2), camera: savedCameraSchema.optional(), settings: settingsSchema.optional() }),
  z.object({ scope: z.literal("figure"), pose: ultimateRigPoseSchema, height: z.number().default(0) }),
  z.object({ scope: z.literal("camera"), camera: savedCameraSchema }),
]));
export type SavedScene = z.infer<typeof savedSceneSchema>;
// Distributes over the scope union so each scope keeps its own fields.
export type SavedSceneInput = SavedScene extends infer T ? T extends unknown ? Omit<T, "id" | "createdAt"> : never : never;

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
