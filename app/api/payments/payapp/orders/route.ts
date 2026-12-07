import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { PLANS } from "@/lib/payments/monthly-plans";
import { paymentUnavailable } from "@/lib/payments/beta-disabled";
import { PAYAPP_SCRIPT, payAppConfig, paymentsOpenFor } from "@/lib/payments/payapp";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Starts a one-month plan pass: stores a pending order with the plan's price from
 * the server's catalog and returns what payapp-lite needs to open the payment window.
 * Nothing is granted here; the verified feedback call completes the order.
 */
export async function POST(req: Request) {
  const config = payAppConfig();
  if (!config) return paymentUnavailable();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: FRIENDLY.paymentLogin }, { status: 401 });
  if (!paymentsOpenFor(config, user.email)) return paymentUnavailable();
  const parsed = z.object({ planId: z.enum(PLANS.map((plan) => plan.id) as [string, ...string[]]), agreed: z.literal(true) }).strict().safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: FRIENDLY.planPick }, { status: 400 });
  const plan = PLANS.find((item) => item.id === parsed.data.planId)!;
  const sb = serverSupabase();

  const current = await sb.from("user_plans").select("plan_id").eq("user_id", user.id).maybeSingle();
  if (current.data?.plan_id === "admin") return NextResponse.json({ error: FRIENDLY.planAdmin, code: "ADMIN_PLAN_ACTIVE" }, { status: 409 });
  // One pass at a time: a new one can be bought after the current one ends.
  const active = await sb.rpc("active_paid_order", { p_owner: user.id });
  if (active.error) return NextResponse.json({ error: FRIENDLY.planCheck }, { status: 503 });
  if (active.data) return NextResponse.json({ error: FRIENDLY.planActive, code: "PLAN_ACTIVE" }, { status: 409 });
  // The price must match the DB catalog, which activate_paid_plan checks again.
  const catalog = await sb.from("plans").select("price_krw,monthly_credits").eq("id", plan.id).eq("kind", "paid").maybeSingle();
  if (!catalog.data || catalog.data.price_krw !== plan.price) {
    console.error("[payapp/orders] catalog mismatch", plan.id);
    return NextResponse.json({ error: FRIENDLY.planInfo }, { status: 503 });
  }

  const orderId = `pa_${randomUUID().replace(/-/g, "")}`;
  const { error } = await sb.from("payment_orders").insert({
    order_id: orderId, user_id: user.id, pack_id: plan.id, amount: plan.price, credits: catalog.data.monthly_credits, status: "pending", provider: "payapp",
  });
  if (error) {
    logFailure("payapp/orders", error);
    return NextResponse.json({ error: FRIENDLY.orderFailed }, { status: 500 });
  }
  return NextResponse.json({
    orderId,
    script: PAYAPP_SCRIPT,
    params: {
      userid: config.userid,
      shopname: config.shopname,
      goodname: `클릭툰 ${plan.name} 1개월`,
      price: String(plan.price),
      feedbackurl: `${config.appUrl}/api/payments/payapp/feedback`,
      // PayApp POSTs to returnurl, so it goes through a route that turns it into a GET.
      returnurl: `${config.appUrl}/api/payments/payapp/return?order=${orderId}`,
      redirecturl: `${config.appUrl}/api/payments/payapp/return?order=${orderId}`,
      var1: orderId,
      smsuse: "n",
      checkretry: "y",
      // Open the card/payment window directly instead of a "payment request" (link) page,
      // and skip PayApp's receipt page so the buyer comes straight back.
      redirectpay: "1",
      skip_cstpage: "y",
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
