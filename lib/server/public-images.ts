import { REF_BUCKET, RESULT_BUCKET, serverSupabase } from "@/lib/supabase/server";
import { THUMB_BUCKET } from "@/lib/server/saved-poses";
import { AVATAR_BUCKET } from "@/lib/server/creators";
import { characterImageId } from "@/lib/server/shared-characters";
import { PUBLIC_AVATAR_PATH, type PublicImageKind } from "@/lib/feed/public-images";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ImageSource = { bucket: string; path: string };

/**
 * Where the picture behind /api/public-images/{kind}/{id} lives, only while the public
 * may see it; null otherwise (unknown id, private, deleted, unfinished).
 * - avatar: the public profile still references this picture version.
 * - character: shared by its maker now, and still showing this picture.
 * - saved:  a public, not deleted saved pose with a thumbnail.
 * - result, card: a finished result with a picture that is public itself, or that a public
 *   saved pose shows "결과 그림과 함께 공개" (the feed lists it through the pose).
 */
export async function publicImageSource(kind: PublicImageKind, id: string): Promise<ImageSource | null> {
  const sb = serverSupabase();
  if (kind === "avatar") {
    const path = id.replace("-", "/");
    if (!PUBLIC_AVATAR_PATH.test(path) || id.includes("/")) return null;
    const { data } = await sb.from("creator_profiles").select("public_id")
      .eq("public_id", path.split("/")[0]).eq("avatar_path", path).maybeSingle();
    return data ? { bucket: AVATAR_BUCKET, path } : null;
  }
  if (kind === "character") {
    const characterId = id.slice(0, 36);
    if (!UUID.test(characterId)) return null;
    const { data } = await sb.from("characters").select("ref_path").eq("id", characterId).eq("visibility", "shared").is("deleted_at", null).maybeSingle();
    return data && characterImageId(characterId, data.ref_path as string) === id ? { bucket: REF_BUCKET, path: data.ref_path as string } : null;
  }
  if (!UUID.test(id)) return null;
  if (kind === "saved") {
    const { data } = await sb.from("saved_poses").select("thumb_path").eq("id", id).is("deleted_at", null).neq("visibility", "private").maybeSingle();
    return data?.thumb_path ? { bucket: THUMB_BUCKET, path: data.thumb_path as string } : null;
  }
  const { data } = await sb.from("generations").select("owner,result_path,status,visibility").eq("id", id).maybeSingle();
  if (!data?.result_path || data.status !== "done") return null;
  if (data.visibility === "private") {
    const shown = await sb.from("saved_poses").select("id").eq("result_generation_id", id).eq("owner", data.owner).is("deleted_at", null).eq("visibility", "with_image").limit(1);
    if (!shown.data?.length) return null;
  }
  return { bucket: RESULT_BUCKET, path: data.result_path as string };
}
