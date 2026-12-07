import { getSessionUser } from "@/lib/supabase/session";
import { readPrivateImage } from "@/lib/storage/images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_TYPES = new Set(["image/webp", "image/png", "image/jpeg"]);
const HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'",
};

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response(null, { status: 401, headers: HEADERS });
  const { id } = await params;
  if (!UUID.test(id)) return new Response(null, { status: 404, headers: HEADERS });
  const upstream = await readPrivateImage(user.id, id, req.headers.get("if-none-match")).catch(() => null);
  const headers = new Headers(HEADERS);
  const etag = upstream?.headers.get("etag");
  if (etag) headers.set("ETag", etag);
  if (upstream?.status === 304) return new Response(null, { status: 304, headers });
  const type = upstream?.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!upstream?.ok || !upstream.body || !IMAGE_TYPES.has(type)) {
    void upstream?.body?.cancel();
    return new Response(null, { status: 404, headers: HEADERS });
  }
  headers.set("Content-Type", type);
  const length = upstream.headers.get("content-length");
  if (length) headers.set("Content-Length", length);
  return new Response(upstream.body, { headers });
}
