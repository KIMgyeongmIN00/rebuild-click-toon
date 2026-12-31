/**
 * Result image downloads shared by the workshop toolbar and 내 작품 (gallery).
 * Browser only: uses fetch, canvas and a temporary <a download>.
 */

const FALLBACK_BASE = "클릭툰";
/** Character names the gallery shows for a removed character; never used in a file name. */
const PLACEHOLDER_NAMES = new Set(["(삭제됨)"]);

/**
 * File name stem from character names, the workshop convention: names joined
 * by "_", characters that file systems reject removed, at most 40 characters,
 * "클릭툰" when nothing is left.
 */
export function downloadBaseName(names: (string | null | undefined)[]): string {
  const unique = Array.from(new Set(names.map((name) => name?.trim()).filter((name): name is string => !!name && !PLACEHOLDER_NAMES.has(name))));
  return (unique.join("_") || FALLBACK_BASE).replace(/[\\/:*?"<>|]+/g, "").slice(0, 40) || FALLBACK_BASE;
}

type CounterStorage = Pick<Storage, "getItem" | "setItem">;

/**
 * Next numbered PNG name for a stem — 카일-1.png, 카일-2.png … — counted per
 * stem in this browser (same key as the workshop). Starts from 1 when storage is blocked.
 */
export function nextDownloadFileName(base: string, storage: CounterStorage | null): string {
  const key = `clicktoon:download-count:${base}`;
  let next = 1;
  try {
    if (storage) {
      next = (Number(storage.getItem(key)) || 0) + 1;
      storage.setItem(key, String(next));
    }
  } catch { /* storage blocked: start from 1 */ }
  return `${base}-${next}.png`;
}

function saveHref(href: string, filename: string) {
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Redraws an image blob as PNG and saves it. Throws when the blob is not a decodable image. */
async function saveBlobAsPng(blob: Blob, filename: string) {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!png) throw new Error("encode failed");
  const href = URL.createObjectURL(png);
  saveHref(href, filename);
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

/** Saves an image as PNG. Falls back to the original file when the image cannot be redrawn. */
export async function downloadAsPng(url: string, filename: string) {
  try {
    await saveBlobAsPng(await (await fetch(url)).blob(), filename);
  } catch {
    saveHref(url, filename);
  }
}

/** Saves the file as it is stored, without redrawing it. False when it could not be read. */
export async function downloadOriginal(url: string, filename: string): Promise<boolean> {
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return false;
    const href = URL.createObjectURL(await response.blob());
    saveHref(href, filename);
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
    return true;
  } catch {
    return false;
  }
}

export type ResultDownload = "saved" | "missing" | "failed";

/**
 * Saves the owner's original result of a generation as PNG. The signed URL is
 * asked again from `/api/generations/:id` (owner checked on the server, fresh
 * expiry), so an old list URL that expired still downloads.
 * "missing": no original (deleted, not the owner, or not finished).
 * "failed": network or image error; nothing was saved.
 */
export async function downloadGenerationResult(generationId: string, filename: string): Promise<ResultDownload> {
  let url: string | null = null;
  try {
    const response = await fetch(`/api/generations/${encodeURIComponent(generationId)}`, { cache: "no-store" });
    if (response.status === 404) return "missing";
    if (!response.ok) return "failed";
    url = ((await response.json()) as { result_url?: string | null }).result_url ?? null;
  } catch {
    return "failed";
  }
  if (!url) return "missing";
  try {
    const image = await fetch(url);
    if (!image.ok) return image.status === 400 || image.status === 404 ? "missing" : "failed";
    const blob = await image.blob();
    try {
      await saveBlobAsPng(blob, filename);
    } catch {
      // The browser could not redraw it: save the original bytes instead.
      if (!blob.type.startsWith("image/")) return "failed";
      const href = URL.createObjectURL(blob);
      saveHref(href, filename);
      setTimeout(() => URL.revokeObjectURL(href), 10_000);
    }
    return "saved";
  } catch {
    return "failed";
  }
}
