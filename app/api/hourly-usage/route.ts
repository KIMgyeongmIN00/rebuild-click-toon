import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: FRIENDLY.login }, { status: 401 });
  const { data, error } = await serverSupabase().rpc("hourly_usage_status", { p_owner: user.id });
  if (error) return NextResponse.json({ error: FRIENDLY.usageLoad }, { status: 503 });
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}
