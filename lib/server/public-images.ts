import { RESULT_BUCKET, serverSupabase } from "@/lib/supabase/server";
import { THUMB_BUCKET } from "@/lib/server/saved-poses";
import type { PublicImageKind } from "@/lib/feed/public-images";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ImageSource = { bucket: string; path: string };

/**
 * Where the picture behind /api/public-images/{kind}/{id} lives, only while the public
 * may see it; null otherwise (unknown id, private, deleted, unfinished).
 * - saved:  a public, not deleted saved pose with a thumbnail.
 * - result: a finished result with a picture that is public itself, or that a public
 *   saved pose shows "결과 그림과 함께 공개" (the feed lists it through the pose).
 */
export async function publicImageSource(kind: PublicImageKind, id: string): Promise<ImageSource | null> {
  if (!UUID.test(id)) return null;
  const sb = serverSupabase();
  if (kind === "saved") {
    const { data } = await sb.from("saved_poses").select("thumb_path").eq("id", id).is("deleted_at", null).neq("visibility", "private").maybeSingle();
    return data?.thumb_path ? { bucket: THUMB_BUCKET, path: data.thumb_path as string } : null;
  }
  const { data } = await sb.from("generations").select("result_path,status,visibility").eq("id", id).maybeSingle();
  if (!data?.result_path || data.status !== "done") return null;
  if (data.visibility === "private") {
    const shown = await sb.from("saved_poses").select("id").eq("result_generation_id", id).is("deleted_at", null).eq("visibility", "with_image").limit(1);
    if (!shown.data?.length) return null;
  }
  return { bucket: RESULT_BUCKET, path: data.result_path as string };
}
