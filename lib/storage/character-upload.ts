/** Shared character reference upload policy. Photo pose inputs have a separate limit. */
export const ALLOWED_MIME: readonly string[] = ["image/png", "image/jpeg", "image/webp"];
export const MAX_BYTES = 10 * 1024 * 1024;
