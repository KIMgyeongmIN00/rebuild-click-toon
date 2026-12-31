// Server only. Turns a finished concept into the character's picture, and settles characters that
// were made from choices and are still waiting for one.
import { nanoid } from "nanoid";
import { REF_BUCKET, RESULT_BUCKET, type serverSupabase } from "@/lib/supabase/server";
import { downloadImage, removeImages, uploadImage } from "@/lib/storage/images";
import { isPendingRef } from "@/lib/characters/concept-job";
import { logFailure } from "@/lib/server/log";

type Db = ReturnType<typeof serverSupabase>;
type Draft = { id: string; ref_path: string; created_at?: string };

/** How the file of an adopted result begins, so a character's picture tells which job drew it. */
export const conceptFileName = (generationId: string) => `concept-${generationId.slice(0, 8)}-`;

/** Copies the result into the character. Returns the new path, or null when the character is gone. */
export async function adoptConcept(sb: Db, owner: string, character: Draft, generation: { id: string; result_path: string }): Promise<string | null> {
  const name = conceptFileName(generation.id);
  // The page and the character list can both arrive here for one job.
  if (character.ref_path.includes(`/${name}`)) return character.ref_path;
  const file = await downloadImage(RESULT_BUCKET, generation.result_path);
  if (file.error || !file.data) throw file.error ?? new Error("result download failed");
  const path = `${character.ref_path.split("/")[0]}/${name}${nanoid(12)}.png`;
  const up = await uploadImage(REF_BUCKET, path, Buffer.from(await file.data.arrayBuffer()), { contentType: file.data.type || "image/png", upsert: false });
  if (up.error) throw up.error;
  const updated = await sb.from("characters")
    .update({ ref_path: path, thumb_path: null, updated_at: new Date().toISOString() })
    .eq("id", character.id).eq("owner", owner).eq("ref_path", character.ref_path).is("deleted_at", null).select("id");
  if (updated.error) throw updated.error;
  if (!updated.data?.length) {
    await removeImages(REF_BUCKET, [path]);
    const now = await sb.from("characters").select("ref_path").eq("id", character.id).eq("owner", owner).is("deleted_at", null).maybeSingle();
    if (now.error) throw now.error;
    return now.data?.ref_path ?? null;
  }
  const asset = await sb.from("character_assets").insert({ character_id: character.id, owner, kind: "front", path, sort: 1 });
  if (asset.error) logFailure("characters", asset.error);
  return path;
}

const ABANDONED_MS = 10 * 60_000;

/**
 * Gives finished drafts their picture and removes the ones whose job failed, also when the member
 * closed the page. Rows still being drawn come back unchanged; an error leaves the row as it is.
 */
export async function settleDrafts<T extends Draft>(sb: Db, owner: string, rows: T[]): Promise<T[]> {
  const settled = await Promise.all(rows.map(async (row) => {
    if (!isPendingRef(row.ref_path)) return row;
    try {
      const job = await sb.from("generations").select("id,status,result_path").eq("character_id", row.id).eq("owner", owner)
        .eq("kind", "concept").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (job.error) throw job.error;
      if (job.data?.status === "done" && job.data.result_path) {
        const path = await adoptConcept(sb, owner, row, job.data as { id: string; result_path: string });
        return path ? { ...row, ref_path: path, thumb_path: null } : null;
      }
      const abandoned = !job.data && Date.now() - Date.parse(row.created_at ?? "") > ABANDONED_MS;
      if (job.data?.status !== "failed" && !abandoned) return row;
      const removed = await sb.rpc("soft_delete_character", { p_character_id: row.id, p_owner: owner });
      if (removed.error) throw removed.error;
      return null;
    } catch (error) {
      logFailure("characters", error);
      return row;
    }
  }));
  return settled.filter((row): row is Awaited<T> & T => row !== null);
}
