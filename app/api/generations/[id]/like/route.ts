import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { UUID } from "@/lib/server/feed";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function likeable(id: string) {
  if (!UUID.test(id)) return false;
  const { data } = await serverSupabase().from("generations").select("id").eq("id", id).eq("status", "done").neq("visibility", "private").maybeSingle();
  return !!data;
}

/** Likes a public result. One per person; idempotent. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!(await likeable(id))) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { error } = await serverSupabase().from("generation_likes").upsert({ generation_id: id, user_id: user.id }, { onConflict: "generation_id,user_id", ignoreDuplicates: true });
  return error ? NextResponse.json({ error: FRIENDLY.likeFailed }, { status: 500 }) : NextResponse.json({ liked: true });
}

/** Takes the like back. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { error } = await serverSupabase().from("generation_likes").delete().eq("generation_id", id).eq("user_id", user.id);
  return error ? NextResponse.json({ error: FRIENDLY.likeFailed }, { status: 500 }) : NextResponse.json({ liked: false });
}
