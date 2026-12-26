import { NextRequest, NextResponse } from "next/server";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { cleanPayload, decodeThumb, SAVED_POSE_COLUMNS, saveRequestSchema, toEntries, uploadThumb, type SavedPoseRow } from "@/lib/server/saved-poses";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** My saved poses (W14), newest first, with collections. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sb = serverSupabase();
  const [poses, collections] = await Promise.all([
    sb.from("saved_poses").select(SAVED_POSE_COLUMNS).eq("owner", user.id).is("deleted_at", null).order("created_at", { ascending: false }).limit(200),
    sb.from("pose_collections").select("id,name").eq("owner", user.id).order("created_at"),
  ]);
  if (poses.error || collections.error) {
    logFailure("saved-poses", (poses.error ?? collections.error));
    return NextResponse.json({ error: FRIENDLY.posesLoad }, { status: 500 });
  }
  const items = await toEntries(poses.data as SavedPoseRow[]);
  return NextResponse.json({ items, collections: collections.data }, { headers: { "Cache-Control": "no-store" } });
}

/** Saves a pose to my account, with an optional thumbnail, collection and visibility (W14-W17). */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
  const parsed = saveRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: FRIENDLY.poseSaveCheck }, { status: 400 });
  const input = parsed.data;
  const data = cleanPayload(input.scope, input.data);
  if (!data) return NextResponse.json({ error: FRIENDLY.poseSaveRead }, { status: 400 });
  if (input.visibility === "with_image" && !input.resultGenerationId) return NextResponse.json({ error: FRIENDLY.resultRequired, code: "RESULT_REQUIRED" }, { status: 400 });
  const thumb = input.thumbDataUrl ? decodeThumb(input.thumbDataUrl) : null;
  if (input.thumbDataUrl && !thumb) return NextResponse.json({ error: FRIENDLY.poseSaveRead }, { status: 400 });

  const sb = serverSupabase();
  if (input.collectionId) {
    // The foreign key alone would accept another member's collection.
    const own = await sb.from("pose_collections").select("id").eq("id", input.collectionId).eq("owner", user.id).maybeSingle();
    if (own.error) {
      logFailure("saved-poses collection", own.error);
      return NextResponse.json({ error: FRIENDLY.poseSaveFailed }, { status: 500 });
    }
    if (!own.data) return NextResponse.json({ error: FRIENDLY.poseSaveCheck }, { status: 400 });
  }
  const inserted = await sb.from("saved_poses").insert({
    owner: user.id, name: input.name, scope: input.scope, data, tags: input.tags,
    collection_id: input.collectionId ?? null, visibility: input.visibility,
    description: input.description?.trim() || null,
    result_generation_id: input.visibility === "with_image" ? input.resultGenerationId : null,
  }).select(SAVED_POSE_COLUMNS).single();
  if (inserted.error) {
    const notOwned = /RESULT_NOT_OWNED/.test(inserted.error.message);
    if (!notOwned) logFailure("saved-poses insert", inserted.error);
    return NextResponse.json({ error: notOwned ? FRIENDLY.resultNotOwned : FRIENDLY.poseSaveFailed }, { status: notOwned ? 400 : 500 });
  }
  let row = inserted.data as SavedPoseRow;
  if (thumb) {
    const path = await uploadThumb(user.id, row.id, thumb);
    if (path) {
      const updated = await sb.from("saved_poses").update({ thumb_path: path }).eq("id", row.id).eq("owner", user.id).select(SAVED_POSE_COLUMNS).single();
      if (!updated.error) row = updated.data as SavedPoseRow;
    }
  }
  const [item] = await toEntries([row]);
  return NextResponse.json({ item }, { status: 201 });
}
