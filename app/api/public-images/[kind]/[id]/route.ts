import { after, NextResponse } from "next/server";
import { readImage } from "@/lib/storage/images";
import { publicImageSource } from "@/lib/server/public-images";
import { PUBLIC_IMAGE_KINDS, PUBLIC_IMAGE_CACHE_CONTROL, PUBLIC_IMAGE_EDGE_CACHE_CONTROL, PUBLIC_IMAGE_ERROR_CACHE_CONTROL, type PublicImageKind } from "@/lib/feed/public-images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IMAGE_TYPES = new Set(["image/webp", "image/png", "image/jpeg"]);

const cacheHeaders = { "Cache-Control": PUBLIC_IMAGE_CACHE_CONTROL, "X-Content-Type-Options": "nosniff" };

/** Workers Cache API. Absent outside Cloudflare (next dev), then every request goes to the checks below. */
const edgeCache = (): Cache | null => (globalThis as { caches?: { default?: Cache } }).caches?.default ?? null;

const notFound = () => NextResponse.json({ error: "not found" }, { status: 404, headers: { "Cache-Control": PUBLIC_IMAGE_ERROR_CACHE_CONTROL } });

/**
 * A public picture for the feed, popular chart, feed detail and creator profile:
 * A saved pose thumbnail, result, or versioned avatar. Checks that the item is
 * public right now, then streams the file from the Worker cache or R2.
 * Only 200 responses are kept internally. Browser responses are private. Never
 * redirects to a signed URL: its address (and the Location header) holds the storage path,
 * which holds the owner's auth id or a character id. 404 when private, deleted or unknown.
 */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  if (!(PUBLIC_IMAGE_KINDS as readonly string[]).includes(kind)) return notFound();
  const source = await publicImageSource(kind as PublicImageKind, id).catch(() => null);
  if (!source) return notFound();
  // The key is the path alone: no query, no cookie, no user.
  const cache = edgeCache();
  const key = new Request(new URL(`/api/public-images/${kind}/${encodeURIComponent(id)}`, req.url).href);
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) {
    const tag = hit.headers.get("etag");
    if (tag && req.headers.get("if-none-match") === tag) return new Response(null, { status: 304, headers: { ...cacheHeaders, ETag: tag } });
    const response = new Response(hit.body, hit);
    response.headers.set("Cache-Control", PUBLIC_IMAGE_CACHE_CONTROL);
    return response;
  }
  const upstream = await readImage(source.bucket, source.path, req.headers.get("if-none-match")).catch(() => null);
  const etag = upstream?.headers.get("etag");
  if (upstream?.status === 304) return new Response(null, { status: 304, headers: { ...cacheHeaders, ...(etag ? { ETag: etag } : {}) } });
  const type = upstream?.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!upstream?.ok || !upstream.body || !IMAGE_TYPES.has(type)) {
    if (upstream && ![200, 400, 404].includes(upstream.status)) console.error("[public-images]", kind, upstream.status);
    void upstream?.body?.cancel();
    return notFound();
  }
  // Only these headers are passed on: nothing from Storage that could name the path.
  const headers: Record<string, string> = { ...cacheHeaders, "Content-Type": type, "Content-Security-Policy": "default-src 'none'" };
  const length = upstream.headers.get("content-length");
  if (length) headers["Content-Length"] = length;
  if (etag) headers.ETag = etag;
  const response = new Response(upstream.body, { status: 200, headers });
  if (cache) {
    const copy = response.clone();
    copy.headers.set("Cache-Control", PUBLIC_IMAGE_EDGE_CACHE_CONTROL);
    after(() => cache.put(key, copy).catch(() => console.error("[public-images] edge put failed")));
  }
  return response;
}
