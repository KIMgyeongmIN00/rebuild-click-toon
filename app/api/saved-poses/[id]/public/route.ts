import { NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { SAVED_POSE_COLUMNS, toPublicEntry, withoutCharacters, type SavedPoseRow } from "@/lib/server/saved-poses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A public saved pose, for "이 구도로 만들기" from the feed. Anyone may read it. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { data, error } = await serverSupabase().from("saved_poses").select(SAVED_POSE_COLUMNS)
    .eq("id", id).is("deleted_at", null).neq("visibility", "private").maybeSingle();
  if (error || !data) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { owner: _owner, ...row } = data as SavedPoseRow;
  void _owner;
  return NextResponse.json({ item: withoutCharacters({ ...toPublicEntry({ ...row, owner: "" }), collectionId: null }) });
}
