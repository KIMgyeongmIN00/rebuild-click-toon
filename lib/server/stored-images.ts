// Server only. Every stored image, newest first, for the administrator's download page.
// Callers check isAdmin first. Owners and storage paths never leave this file.
import { resultThumbPath } from "@/lib/server/result-images";
import { imageUrls } from "@/lib/storage/images";
import { STORED_IMAGE_PAGE_SIZE, type StoredImage, type StoredImageKind, type StoredImagePage } from "@/lib/storage/stored-images";
import { RESULT_BUCKET, serverSupabase } from "@/lib/supabase/server";

type Row = { id: string; source_bucket: Exclude<StoredImageKind, "small">; source_path: string; content_type: string; byte_size: number; verified_at: string };

/** `<owner>/<id>.thumb.webp` for results, `<character>/thumb.webp` for characters. */
const SMALL = "thumb.webp";

/** Result id → id of its small copy. A picture without one is shown from its original. */
async function smallCopies(rows: Row[]): Promise<Map<string, string>> {
  const originals = rows.filter((row) => row.source_bucket === RESULT_BUCKET && !row.source_path.endsWith(SMALL));
  const found = new Map<string, string>();
  if (!originals.length) return found;
  const { data } = await serverSupabase().from("generations").select("id,owner,result_path")
    .in("result_path", originals.map((row) => row.source_path)).returns<{ id: string; owner: string; result_path: string }[]>();
  const thumbs = new Map((data ?? []).map((work) => [work.result_path, resultThumbPath(work.owner, work.id)]));
  const urls = await imageUrls(RESULT_BUCKET, [...thumbs.values()]).catch(() => new Map<string, string | null>());
  for (const row of originals) {
    const id = urls.get(thumbs.get(row.source_path) ?? "")?.split("/").pop();
    if (id) found.set(row.id, id);
  }
  return found;
}

export async function storedImagePage(kind: StoredImageKind | null, after: { savedAt: string; id: string } | null): Promise<StoredImagePage> {
  let query = serverSupabase().from("image_object_map")
    .select("id,source_bucket,source_path,content_type,byte_size,verified_at", after ? undefined : { count: "exact" })
    .eq("copy_state", "verified");
  if (kind === "small") query = query.like("source_path", `%${SMALL}`);
  else if (kind) query = query.eq("source_bucket", kind).not("source_path", "like", `%${SMALL}`);
  if (after) query = query.or(`verified_at.lt."${after.savedAt}",and(verified_at.eq."${after.savedAt}",id.lt.${after.id})`);
  const { data, error, count } = await query.order("verified_at", { ascending: false }).order("id", { ascending: false })
    .limit(STORED_IMAGE_PAGE_SIZE + 1).returns<Row[]>();
  if (error) throw error;
  const rows = (data ?? []).slice(0, STORED_IMAGE_PAGE_SIZE);
  const last = rows.at(-1);
  const small = await smallCopies(rows);
  return {
    items: rows.map((row): StoredImage => ({
      id: row.id, kind: row.source_path.endsWith(SMALL) ? "small" : row.source_bucket, type: row.content_type,
      size: row.byte_size, savedAt: row.verified_at, preview: small.get(row.id) ?? row.id,
    })),
    next: last && (data ?? []).length > STORED_IMAGE_PAGE_SIZE ? `${last.verified_at}_${last.id}` : null,
    total: after ? null : count ?? null,
  };
}
