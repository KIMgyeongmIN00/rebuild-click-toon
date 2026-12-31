// Server only. An image for one signed-in reader: never cached, and nothing from storage that could name the path.
const IMAGE_TYPES = new Set(["image/webp", "image/png", "image/jpeg"]);
export const PRIVATE_IMAGE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'",
};

export function privateImageResponse(upstream: Response | null): Response {
  const headers = new Headers(PRIVATE_IMAGE_HEADERS);
  const etag = upstream?.headers.get("etag");
  if (etag) headers.set("ETag", etag);
  if (upstream?.status === 304) return new Response(null, { status: 304, headers });
  const type = upstream?.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!upstream?.ok || !upstream.body || !IMAGE_TYPES.has(type)) {
    void upstream?.body?.cancel();
    return new Response(null, { status: 404, headers: PRIVATE_IMAGE_HEADERS });
  }
  headers.set("Content-Type", type);
  const length = upstream.headers.get("content-length");
  if (length) headers.set("Content-Length", length);
  return new Response(upstream.body, { headers });
}
