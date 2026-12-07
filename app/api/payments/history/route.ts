import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The signed-in user's payment orders, newest first. Payment keys and other
 * provider identifiers stay on the server.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data, error } = await serverSupabase()
    .from("payment_orders")
    .select("order_id,pack_id,amount,credits,status,method,approved_at,fail_message,created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    logFailure("payments/history", error);
    return NextResponse.json({ error: FRIENDLY.historyLoad }, { status: 500 });
  }
  return NextResponse.json({ items: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}
