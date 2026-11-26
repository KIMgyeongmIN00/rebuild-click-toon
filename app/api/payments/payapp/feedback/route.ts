import { NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { PAY_STATE, payAppConfig, verifyFeedback } from "@/lib/payments/payapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (body: "SUCCESS" | "FAIL", status = 200) =>
  new NextResponse(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/**
 * PayApp's server-to-server result call (feedbackurl). Only a call that passes
 * the seller id, 연동 KEY / VALUE and hash checks, and whose price matches the
 * stored order, can complete it. PayApp retries until it reads "SUCCESS", and
 * completion is idempotent, so repeats are harmless.
 */
export async function POST(req: Request) {
  const config = payAppConfig();
  if (!config) return reply("FAIL", 503);
  const form = new URLSearchParams(await req.text());
  if (!verifyFeedback(form, config)) {
    console.error("[payapp/feedback] verification failed", { mul_no: form.get("mul_no"), pay_state: form.get("pay_state") });
    return reply("FAIL", 403);
  }
  const orderId = form.get("var1") ?? "";
  const mulNo = form.get("mul_no") ?? "";
  const state = form.get("pay_state") ?? "";
  const price = Number(form.get("price"));
  if (!/^pa_[0-9a-f]{32}$/.test(orderId) || !mulNo) {
    console.error("[payapp/feedback] unknown order", { orderId, mulNo, state });
    return reply("SUCCESS"); // Not ours to retry.
  }
  const sb = serverSupabase();

  if (state === PAY_STATE.paid) {
    const { data, error } = await sb.rpc("complete_payapp_order", { p_order_id: orderId, p_mul_no: mulNo, p_price: price, p_pay_type: form.get("pay_type") ?? null });
    if (error) {
      // A wrong price or a different payment is never retried into success; anything else is retried by PayApp.
      const final = /PRICE_MISMATCH|ORDER_NOT_FOUND|ORDER_ALREADY_PAID_OTHER|ORDER_NOT_PENDING|ADMIN_PLAN_ACTIVE/.test(error.message);
      console.error("[payapp/feedback] complete failed", { orderId, mulNo, message: error.message });
      return final ? reply("SUCCESS") : reply("FAIL", 500);
    }
    console.info("[payapp/feedback] paid", { orderId, mulNo, result: data });
    return reply("SUCCESS");
  }
  if (PAY_STATE.canceled.has(state)) {
    const { data, error } = await sb.rpc("cancel_payapp_order", { p_order_id: orderId, p_mul_no: mulNo, p_reason: form.get("cancelmemo") || `pay_state ${state}` });
    if (error) {
      console.error("[payapp/feedback] cancel failed", { orderId, mulNo, message: error.message });
      return /ORDER_NOT_FOUND|ORDER_ALREADY_PAID_OTHER/.test(error.message) ? reply("SUCCESS") : reply("FAIL", 500);
    }
    // A paid order that was cancelled keeps its plan until an operator decides (refund policy).
    if (data === "paid_canceled") console.warn("[payapp/feedback] paid order canceled — review plan and credits", { orderId, mulNo });
    return reply("SUCCESS");
  }
  // 1 requested, 10 waiting for a deposit, 70/71 partial cancel: nothing to grant; logged for operators.
  console.info("[payapp/feedback] state", { orderId, mulNo, state });
  return reply("SUCCESS");
}
