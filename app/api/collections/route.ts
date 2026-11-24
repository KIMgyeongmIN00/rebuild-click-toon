import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** My collections (W16). */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data, error } = await serverSupabase().from("pose_collections").select("id,name").eq("owner", user.id).order("created_at");
  return error ? NextResponse.json({ error: "모음을 불러오지 못했습니다." }, { status: 500 }) : NextResponse.json({ items: data });
}

/** Creates a collection; an existing name returns that collection. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = z.object({ name: z.string().trim().min(1).max(40) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "모음 이름을 확인해 주세요." }, { status: 400 });
  const sb = serverSupabase();
  const { data, error } = await sb.from("pose_collections").upsert({ owner: user.id, name: parsed.data.name }, { onConflict: "owner,name" }).select("id,name").single();
  return error ? NextResponse.json({ error: "모음을 만들지 못했습니다." }, { status: 500 }) : NextResponse.json({ item: data }, { status: 201 });
}
