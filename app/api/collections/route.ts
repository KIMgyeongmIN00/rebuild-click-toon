import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** My collections (W16). */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data, error } = await serverSupabase().from("pose_collections").select("id,name").eq("owner", user.id).order("created_at");
  return error ? NextResponse.json({ error: FRIENDLY.collectionsLoad }, { status: 500 }) : NextResponse.json({ items: data });
}

/** Creates a collection; an existing name returns that collection. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
  const parsed = z.object({ name: z.string().trim().min(1).max(40) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: FRIENDLY.collectionName }, { status: 400 });
  const sb = serverSupabase();
  const { data, error } = await sb.from("pose_collections").upsert({ owner: user.id, name: parsed.data.name }, { onConflict: "owner,name" }).select("id,name").single();
  return error ? NextResponse.json({ error: FRIENDLY.collectionCreate }, { status: 500 }) : NextResponse.json({ item: data }, { status: 201 });
}
