/**
 * Image addresses for public payloads (feed, popular chart, feed detail, creator profile).
 *
 * Storage paths hold the owner's auth id (`pose-thumbs/<user id>/…`) or a character id
 * (`results/<character id>/…`), and a signed URL carries its path. Public answers
 * therefore never sign: they point at /api/public-images/…, which checks that the item
 * is public at that moment and streams the file. Shared by server and browser.
 */
export type PublicImageKind = "saved" | "result";

export const PUBLIC_IMAGE_KINDS: readonly PublicImageKind[] = ["saved", "result"];

/** Seconds a browser may reuse a public picture: un-publishing reaches everyone within this time. */
export const PUBLIC_IMAGE_MAX_AGE = 300;

/** `saved`: a public saved pose's thumbnail. `result`: a public result's picture (or one shown with a public pose). */
export const publicImageUrl = (kind: PublicImageKind, id: string) => `/api/public-images/${kind}/${encodeURIComponent(id)}`;
