import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { legacyQuote, PLANS } from "@/lib/payments/monthly-plans";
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
  if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
  if (!paymentsOpenFor(config, user.email)) return paymentUnavailable();
  const parsed = z.object({ planId: z.enum(PLANS.map((plan) => plan.id) as [string, ...string[]]), agreed: z.literal(true), version: z.string().min(1).max(256).optional() }).strict().safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: FRIENDLY.planPick }, { status: 400 });
  const plan = PLANS.find((item) => item.id === parsed.data.planId)!;
  const sb = serverSupabase();

  const orderId = `pa_${randomUUID().replace(/-/g, "")}`;
  const { data, error } = await sb.rpc("create_payapp_order", {
    p_owner: user.id,
    p_order_id: orderId,
    p_plan: plan.id,
    p_version: parsed.data.version ?? legacyQuote(plan),
  });
  if (error || !data) {
    const code = error?.message;
    if (code === "ADMIN_PLAN_ACTIVE") return NextResponse.json({ error: FRIENDLY.planAdmin, code }, { status: 409 });
    if (code === "PLAN_ACTIVE") return NextResponse.json({ error: FRIENDLY.planActive, code }, { status: 409 });
    if (code === "PLAN_CHANGED") return NextResponse.json({ error: FRIENDLY.planChanged, code }, { status: 409 });
    logFailure("payapp/orders", error);
    return NextResponse.json({ error: FRIENDLY.orderFailed }, { status: 503 });
  }
  return NextResponse.json({
    orderId,
    script: PAYAPP_SCRIPT,
    params: {
      userid: config.userid,
      shopname: config.shopname,
      goodname: `클릭툰 ${data.name} 1개월`,
      price: String(data.price),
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
