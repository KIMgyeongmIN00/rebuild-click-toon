// Server only. Reading a member's own drawing styles and taking in their pictures.
import { nanoid } from "nanoid";
import { REF_BUCKET } from "@/lib/supabase/server";
import { imageUrls, removeImages, uploadImage } from "@/lib/storage/images";
import { ALLOWED_MIME, MAX_BYTES } from "@/lib/storage/character-upload";
import { DRAWING_STYLE_NAME, type DrawingStyle } from "@/lib/drawing-styles";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const STYLE_FIELDS = "id,name,paths,created_at";
export type StyleRow = { id: string; name: string; paths: string[]; created_at: string };

/** A picture's key on the screen: its file name, which says nothing about where it is kept. */
export const imageKey = (path: string) => path.split("/").pop()!.replace(/\.\w+$/, "");

export async function styleItems(rows: StyleRow[]): Promise<DrawingStyle[]> {
  const urls = await imageUrls(REF_BUCKET, rows.flatMap((row) => row.paths));
  return rows.map((row) => ({
    id: row.id, name: row.name, createdAt: row.created_at,
    images: row.paths.map((path) => ({ key: imageKey(path), url: urls.get(path) ?? null })),
  }));
}

export const styleName = (value: unknown) => {
  const name = typeof value === "string" ? value.trim() : "";
  return name && [...name].length <= DRAWING_STYLE_NAME ? name : null;
};

/** The pictures of a form, or the message of the first one that cannot be used. */
export function styleFiles(form: FormData): File[] | string {
  const files = form.getAll("file").filter((file): file is File => file instanceof File && file.size > 0);
  if (files.some((file) => !ALLOWED_MIME.includes(file.type))) return FRIENDLY.imageType;
  if (files.some((file) => file.size > MAX_BYTES)) return FRIENDLY.imageTooLarge;
  return files;
}

/** Uploads all or none. */
export async function storeStyleFiles(files: File[]): Promise<string[]> {
  const folder = `style-${nanoid(12)}`, paths: string[] = [];
  try {
    for (const file of files) {
      const path = `${folder}/${nanoid(12)}.${file.type.split("/")[1].replace("jpeg", "jpg")}`;
      const up = await uploadImage(REF_BUCKET, path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
      if (up.error) throw up.error;
      paths.push(path);
    }
  } catch (error) {
    await dropStyleFiles(paths);
    throw error;
  }
  return paths;
}

/** Files that no style ever pointed to. */
export async function dropStyleFiles(paths: string[]): Promise<void> {
  if (!paths.length) return;
  const removed = await removeImages(REF_BUCKET, paths);
  if (removed.error) logFailure("drawing style cleanup", removed.error);
}
