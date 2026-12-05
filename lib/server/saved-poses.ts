import { z } from "zod";
import { savedPayload, savedSceneSchema, VISIBILITIES, type SavedScene } from "@/lib/pose/saved-scenes";
import { RESULT_BUCKET, serverSupabase, signedUrl } from "@/lib/supabase/server";
import { publicImageUrl } from "@/lib/feed/public-images";

export const THUMB_BUCKET = "pose-thumbs";
const MAX_THUMB_BYTES = 400 * 1024;

export type SavedPoseRow = {
  id: string; owner: string; name: string; scope: string; data: Record<string, unknown>; tags: string[];
  collection_id: string | null; thumb_path: string | null; visibility: string; result_generation_id: string | null; created_at: string;
  description?: string | null;
};
export const SAVED_POSE_COLUMNS = "id,owner,name,scope,data,tags,collection_id,thumb_path,visibility,result_generation_id,created_at,description";

/** What a client may send to save a pose. `data` is checked against the same schema the browser uses. */
export const saveRequestSchema = z.object({
  name: z.string().trim().min(1).max(40),
  scope: z.enum(["scene", "figure", "camera"]),
  data: z.record(z.string(), z.unknown()),
  tags: z.array(z.string().trim().min(1).max(20)).max(8).default([]),
  /** 원작자 설명 (optional), shown in the feed's author window. */
  description: z.string().trim().max(300).nullable().optional(),
  collectionId: z.string().uuid().nullable().optional(),
  visibility: z.enum(VISIBILITIES).default("private"),
  resultGenerationId: z.string().uuid().nullable().optional(),
  thumbDataUrl: z.string().max(600_000).nullable().optional(),
}).strict();

/** Validates scope + data with the shared saved-pose schema; returns a clean payload or null. */
export function cleanPayload(scope: string, data: Record<string, unknown>): Record<string, unknown> | null {
  const parsed = savedSceneSchema.safeParse({ id: "x", name: "x", createdAt: 0, scope, ...data });
  return parsed.success ? savedPayload(parsed.data) : null;
}

/** Decodes a small image data URL for the thumbnail bucket. */
export function decodeThumb(dataUrl: string): { bytes: Buffer; type: string } | null {
  const match = /^data:(image\/(?:webp|png|jpeg));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const bytes = Buffer.from(match[2], "base64");
  return bytes.length > 0 && bytes.length <= MAX_THUMB_BYTES ? { bytes, type: match[1] } : null;
}

export async function uploadThumb(owner: string, id: string, thumb: { bytes: Buffer; type: string }): Promise<string | null> {
  const path = `${owner}/${id}.${thumb.type.split("/")[1]}`;
  const { error } = await serverSupabase().storage.from(THUMB_BUCKET).upload(path, thumb.bytes, { contentType: thumb.type, upsert: true });
  return error ? null : path;
}

/** Row to the client's SavedScene shape, with signed thumbnail (and result picture) URLs. */
export async function toEntry(row: SavedPoseRow): Promise<SavedScene & { resultUrl?: string | null; description?: string | null }> {
  const [thumbUrl, resultUrl] = await Promise.all([
    row.thumb_path ? signedUrl(THUMB_BUCKET, row.thumb_path).catch(() => null) : null,
    row.visibility === "with_image" && row.result_generation_id ? resultPicture(row.result_generation_id) : null,
  ]);
  return {
    ...(row.data as object), id: row.id, name: row.name, scope: row.scope, tags: row.tags ?? [], createdAt: Date.parse(row.created_at),
    visibility: row.visibility, collectionId: row.collection_id, thumbUrl, resultGenerationId: row.result_generation_id, resultUrl,
    description: row.description ?? null,
  } as SavedScene & { resultUrl?: string | null; description?: string | null };
}

/**
 * Row to the SavedScene shape for public answers (feed, popular chart, detail, profile).
 * Pictures point at /api/public-images instead of signed URLs, whose paths hold the
 * owner's auth id (`pose-thumbs/<user id>/…`) or a character id (`results/<character id>/…`).
 * No storage request: the image route checks visibility when the picture is fetched.
 * Owner-only views (gallery, workshop) keep using toEntry.
 */
export function toPublicEntry(row: SavedPoseRow): SavedScene & { resultUrl?: string | null; description?: string | null } {
  return {
    ...(row.data as object), id: row.id, name: row.name, scope: row.scope, tags: row.tags ?? [], createdAt: Date.parse(row.created_at),
    visibility: row.visibility, collectionId: row.collection_id,
    thumbUrl: row.thumb_path ? publicImageUrl("saved", row.id) : null,
    resultGenerationId: row.result_generation_id,
    resultUrl: row.visibility === "with_image" && row.result_generation_id ? publicImageUrl("result", row.result_generation_id) : null,
    description: row.description ?? null,
  } as SavedScene & { resultUrl?: string | null; description?: string | null };
}

async function resultPicture(generationId: string): Promise<string | null> {
  const { data } = await serverSupabase().from("generations").select("result_path,status").eq("id", generationId).maybeSingle();
  return data?.status === "done" && data.result_path ? signedUrl(RESULT_BUCKET, data.result_path).catch(() => null) : null;
}

/** Public reads hide which of the owner's characters were on the figures. */
export function withoutCharacters<T extends object>(entry: T): T {
  const figures = (entry as { figures?: unknown }).figures;
  if (!Array.isArray(figures)) return entry;
  return { ...entry, figures: figures.map((figure) => ({ ...(figure as object), characterId: null })) };
}
