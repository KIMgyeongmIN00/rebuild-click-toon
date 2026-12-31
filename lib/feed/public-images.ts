/**
 * Image addresses for public payloads (feed, popular chart, feed detail, creator profile).
 *
 * Storage paths hold the owner's auth id (`pose-thumbs/<user id>/…`) or a character id
 * (`results/<character id>/…`), and a signed URL carries its path. Public answers
 * therefore never sign: they point at /api/public-images/…, which checks that the item
 * is public at that moment and streams the file. Shared by server and browser.
 */
/**
 * "card" is the same picture as "result", made small for lists (lib/storage/card-image.ts).
 * "character" is a shared character's picture, also made small; its id is `<uuid>-<picture version>`.
 */
export type PublicImageKind = "saved" | "result" | "card" | "avatar" | "character";

export const PUBLIC_IMAGE_KINDS: readonly PublicImageKind[] = ["saved", "result", "card", "avatar", "character"];
export const PUBLIC_AVATAR_PATH = /^[0-9a-f]{10}\/[0-9a-f]{16}\.(webp|jpg)$/;

// Only the browser may reuse a response without asking the Worker to authorize it again.
export const PUBLIC_IMAGE_MAX_AGE = 300;
export const PUBLIC_IMAGE_CACHE_CONTROL = `private, max-age=${PUBLIC_IMAGE_MAX_AGE}, must-revalidate`;
// Internal Workers Cache API only. The route checks visibility before matching this copy.
export const PUBLIC_IMAGE_EDGE_MAX_AGE = 3600;
export const PUBLIC_IMAGE_EDGE_CACHE_CONTROL = `public, max-age=${PUBLIC_IMAGE_EDGE_MAX_AGE}, s-maxage=${PUBLIC_IMAGE_EDGE_MAX_AGE}`;
/** Errors are never kept by the browser or the edge. */
export const PUBLIC_IMAGE_ERROR_CACHE_CONTROL = "private, no-store";

/** A saved thumbnail, result picture, or versioned public avatar. */
export const publicImageUrl = (kind: PublicImageKind, id: string) => `/api/public-images/${kind}/${encodeURIComponent(id)}`;

/** The list-sized address of a result picture. Other addresses (thumbnails, examples) stay as they are. */
export const cardImageUrl = (image: string | null): string | null =>
  image?.replace(/^\/api\/public-images\/result\//, "/api/public-images/card/") ?? null;
