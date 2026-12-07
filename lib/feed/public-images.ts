/**
 * Image addresses for public payloads (feed, popular chart, feed detail, creator profile).
 *
 * Storage paths hold the owner's auth id (`pose-thumbs/<user id>/…`) or a character id
 * (`results/<character id>/…`), and a signed URL carries its path. Public answers
 * therefore never sign: they point at /api/public-images/…, which checks that the item
 * is public at that moment and streams the file. Shared by server and browser.
 */
export type PublicImageKind = "saved" | "result" | "avatar";

export const PUBLIC_IMAGE_KINDS: readonly PublicImageKind[] = ["saved", "result", "avatar"];
export const PUBLIC_AVATAR_PATH = /^[0-9a-f]{10}\/[0-9a-f]{16}\.(webp|jpg)$/;

/**
 * Cache time of a public picture. The route checks "is it public now" on every request that
 * reaches it, but a copy that is still fresh in the browser or at the edge is served without that
 * check. So these seconds are how long an un-published picture stays reachable (and how long a
 * re-published one stays hidden at the edge). The bytes of a result never change, only visibility.
 * Not `immutable` for that reason.
 */
/** Browser: un-publishing reaches this browser within this time. */
export const PUBLIC_IMAGE_MAX_AGE = 300;
/** Edge (Workers Cache API): the worst case for an un-published picture is this + the stale window. */
export const PUBLIC_IMAGE_EDGE_MAX_AGE = 3600;
export const PUBLIC_IMAGE_STALE_SECONDS = 60;
export const PUBLIC_IMAGE_CACHE_CONTROL = `public, max-age=${PUBLIC_IMAGE_MAX_AGE}, s-maxage=${PUBLIC_IMAGE_EDGE_MAX_AGE}, stale-while-revalidate=${PUBLIC_IMAGE_STALE_SECONDS}`;
/** Errors are never kept by the browser or the edge. */
export const PUBLIC_IMAGE_ERROR_CACHE_CONTROL = "private, no-store";

/** A saved thumbnail, result picture, or versioned public avatar. */
export const publicImageUrl = (kind: PublicImageKind, id: string) => `/api/public-images/${kind}/${encodeURIComponent(id)}`;
