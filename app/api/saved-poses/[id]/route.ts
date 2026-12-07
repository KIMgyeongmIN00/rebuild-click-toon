import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Deletes (soft) one of my saved poses. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const { data, error } = await serverSupabase().from("saved_poses").update({ deleted_at: new Date().toISOString() })
    .eq("id", id).eq("owner", user.id).is("deleted_at", null).select("id");
  if (error) return NextResponse.json({ error: FRIENDLY.deleteFailed }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
