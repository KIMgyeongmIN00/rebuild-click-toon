import { NextResponse } from "next/server";
import { payAppConfig, paymentsOpenFor } from "@/lib/payments/payapp";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 요금제 화면의 버튼 상태: 이 방문자가 결제할 수 있는지, 이용 중인 이용권이 있는지.
export async function GET() {
  const user = await getSessionUser();
  const enabled = paymentsOpenFor(payAppConfig(), user?.email);
  let active: { name: string; until: string } | null = null;
  if (user && enabled) {
    const sb = serverSupabase();
    const { data: order } = await sb.rpc("active_paid_order", { p_owner: user.id });
    const plan = order ? (await sb.from("user_plans").select("current_period_end,plans(name)").eq("user_id", user.id).maybeSingle()).data : null;
    if (plan?.current_period_end) active = { name: (plan.plans as { name?: string } | null)?.name ?? "", until: plan.current_period_end };
  }
  return NextResponse.json({ signedIn: !!user, enabled, active }, { headers: { "Cache-Control": "no-store" } });
}
