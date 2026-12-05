import { NextResponse } from "next/server";
import { storageObject } from "@/lib/supabase/server";
import { publicImageSource } from "@/lib/server/public-images";
import { PUBLIC_IMAGE_KINDS, PUBLIC_IMAGE_MAX_AGE, type PublicImageKind } from "@/lib/feed/public-images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IMAGE_TYPES = new Set(["image/webp", "image/png", "image/jpeg"]);

const notFound = () => NextResponse.json({ error: "not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * A public picture for the feed, popular chart, feed detail and creator profile:
 * `saved/<saved pose id>` (thumbnail) or `result/<generation id>`. Checks that the item is
 * public right now, then streams the file from Storage with the service role. Never
 * redirects to a signed URL: its address (and the Location header) holds the storage path,
 * which holds the owner's auth id or a character id. 404 when private, deleted or unknown.
 */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  if (!(PUBLIC_IMAGE_KINDS as readonly string[]).includes(kind)) return notFound();
  const source = await publicImageSource(kind as PublicImageKind, id).catch(() => null);
  if (!source) return notFound();
  const upstream = await storageObject(source.bucket, source.path, req.headers.get("if-none-match")).catch(() => null);
  const cache = { "Cache-Control": `public, max-age=${PUBLIC_IMAGE_MAX_AGE}`, "X-Content-Type-Options": "nosniff" };
  const etag = upstream?.headers.get("etag");
  if (upstream?.status === 304) return new Response(null, { status: 304, headers: { ...cache, ...(etag ? { ETag: etag } : {}) } });
  const type = upstream?.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!upstream?.ok || !upstream.body || !IMAGE_TYPES.has(type)) {
    if (upstream && ![200, 400, 404].includes(upstream.status)) console.error("[public-images]", kind, upstream.status);
    void upstream?.body?.cancel();
    return notFound();
  }
  // Only these headers are passed on: nothing from Storage that could name the path.
  const headers: Record<string, string> = { ...cache, "Content-Type": type, "Content-Security-Policy": "default-src 'none'" };
  const length = upstream.headers.get("content-length");
  if (length) headers["Content-Length"] = length;
  if (etag) headers.ETag = etag;
  return new Response(upstream.body, { status: 200, headers });
}
