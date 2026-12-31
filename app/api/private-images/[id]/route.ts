import { getSessionUser } from "@/lib/supabase/session";
import { readPrivateImage } from "@/lib/storage/images";
import { PRIVATE_IMAGE_HEADERS, privateImageResponse } from "@/lib/storage/private-image-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response(null, { status: 401, headers: PRIVATE_IMAGE_HEADERS });
  const { id } = await params;
  if (!UUID.test(id)) return new Response(null, { status: 404, headers: PRIVATE_IMAGE_HEADERS });
  return privateImageResponse(await readPrivateImage(user.id, id, req.headers.get("if-none-match")).catch(() => null));
}
