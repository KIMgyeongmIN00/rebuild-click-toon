import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One of my orders, for the page PayApp returns to while the feedback call completes it. */
export async function GET(_req: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { orderId } = await params;
  if (!/^pa_[0-9a-f]{32}$/.test(orderId)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { data } = await serverSupabase().from("payment_orders").select("order_id,pack_id,amount,credits,status,method,approved_at")
    .eq("order_id", orderId).eq("user_id", user.id).eq("provider", "payapp").maybeSingle();
  if (!data) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ order: data }, { headers: { "Cache-Control": "no-store" } });
}
