import { RESULT_BUCKET } from "@/lib/supabase/server";
import { imageUrls } from "@/lib/storage/images";

/**
 * List thumbnail of a finished result, next to the owner's other files so that
 * account deletion (which empties `results/<owner>/`) removes it too.
 * The browser makes it from the original the first time a list shows it.
 */
export function resultThumbPath(owner: string, generationId: string): string {
  return `${owner}/${generationId}.thumb.webp`;
}

export const MAX_RESULT_THUMB_BYTES = 120 * 1024;
export const RESULT_THUMB_SIZE = 480;

type Row = { id: string; owner: string; status?: string | null; result_path?: string | null };
export type ResultImage = { url: string | null; thumb: string | null };

/** Resolve original and thumbnail addresses in two batches. */
export async function resultImages(rows: Row[]): Promise<Map<string, ResultImage>> {
  const done = rows.filter((row) => (row.status ?? "done") === "done" && row.result_path);
  const [originals, thumbs] = await Promise.all([
    imageUrls(RESULT_BUCKET, done.map((row) => row.result_path)),
    // A missing thumbnail signs as an error, which maps to null.
    imageUrls(RESULT_BUCKET, done.map((row) => resultThumbPath(row.owner, row.id))).catch(() => new Map<string, string | null>()),
  ]);
  return new Map(done.map((row) => [row.id, {
    url: originals.get(row.result_path!) ?? null,
    thumb: thumbs.get(resultThumbPath(row.owner, row.id)) ?? null,
  }]));
}

/** A small WebP from the browser: magic bytes and size only — it is shown back to its owner alone. */
export function decodeResultThumb(dataUrl: unknown): Uint8Array | null {
  if (typeof dataUrl !== "string") return null;
  const match = /^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const bytes = Uint8Array.from(Buffer.from(match[1], "base64"));
  if (bytes.length < 16 || bytes.length > MAX_RESULT_THUMB_BYTES) return null;
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP" ? bytes : null;
}
