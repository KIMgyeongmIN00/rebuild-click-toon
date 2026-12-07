import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function likeable(id: string) {
  const { data } = await serverSupabase().from("saved_poses").select("id").eq("id", id).is("deleted_at", null).neq("visibility", "private").maybeSingle();
  return !!data;
}

/** Likes a public saved pose (H5). Idempotent. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!(await likeable(id))) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { error } = await serverSupabase().from("composition_likes").upsert({ saved_pose_id: id, user_id: user.id }, { onConflict: "saved_pose_id,user_id", ignoreDuplicates: true });
  return error ? NextResponse.json({ error: FRIENDLY.likeFailed }, { status: 500 }) : NextResponse.json({ liked: true });
}

/** Takes the like back. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const { error } = await serverSupabase().from("composition_likes").delete().eq("saved_pose_id", id).eq("user_id", user.id);
  return error ? NextResponse.json({ error: FRIENDLY.likeFailed }, { status: 500 }) : NextResponse.json({ liked: false });
}
