import { isAdmin } from "@/lib/auth/admin";
import { readStoredImage } from "@/lib/storage/images";
import { PRIVATE_IMAGE_HEADERS, privateImageResponse } from "@/lib/storage/private-image-response";
import { getSessionUser } from "@/lib/supabase/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Any stored image, whoever it belongs to: administrators only. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isAdmin(await getSessionUser())) return new Response(null, { status: 404, headers: PRIVATE_IMAGE_HEADERS });
  const { id } = await params;
  if (!UUID.test(id)) return new Response(null, { status: 404, headers: PRIVATE_IMAGE_HEADERS });
  return privateImageResponse(await readStoredImage(id, req.headers.get("if-none-match")).catch(() => null));
}
