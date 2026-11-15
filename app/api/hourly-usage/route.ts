import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const { data, error } = await serverSupabase().rpc("hourly_usage_status", { p_owner: user.id });
  if (error) return NextResponse.json({ error: "이용 현황을 불러오지 못했습니다." }, { status: 503 });
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}
