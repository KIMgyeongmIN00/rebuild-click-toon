// Server only. The small WebP of a public result for feed and profile cards (Cloudflare Images binding).
import { getCloudflareContext } from "@opennextjs/cloudflare";

/** Cards are at most about 180px wide on a 3x phone and 270px on a 2x desktop. One size: each size is billed apart. */
export const CARD_IMAGE_WIDTH = 640;
const CARD_IMAGE_QUALITY = 80;

type ImagesBinding = {
  input(stream: ReadableStream<Uint8Array>): {
    transform(options: { width: number; fit: "scale-down" }): {
      output(options: { format: "image/webp"; quality: number }): Promise<{ response(): Response }>;
    };
  };
};

/**
 * Not named IMAGES on purpose: OpenNext gives a binding of that name to /_next/image, where anyone could
 * ask for any size and use up the monthly transformations. null: no binding, cards show the original.
 */
export function cardImages(): ImagesBinding | null {
  try {
    return (getCloudflareContext().env as { CARD_IMAGES?: ImagesBinding }).CARD_IMAGES ?? null;
  } catch {
    return null;
  }
}

/** Throws when the picture cannot be read or the free monthly transformations are used up (error 9422). */
export async function toCardImage(images: ImagesBinding, original: ReadableStream<Uint8Array>): Promise<ArrayBuffer> {
  const result = await images.input(original)
    .transform({ width: CARD_IMAGE_WIDTH, fit: "scale-down" })
    .output({ format: "image/webp", quality: CARD_IMAGE_QUALITY });
  const bytes = await result.response().arrayBuffer();
  if (!bytes.byteLength) throw new Error("empty card image");
  return bytes;
}
