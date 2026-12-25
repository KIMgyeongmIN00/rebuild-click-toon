import { NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { PAY_STATE, cancelPayment, payAppConfig, verifyFeedback } from "@/lib/payments/payapp";
import { logFailure } from "@/lib/server/log";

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
    console.error("[payapp/feedback] verification failed");
    return reply("FAIL", 403);
  }
  const orderId = form.get("var1") ?? "";
  const mulNo = form.get("mul_no") ?? "";
  const state = form.get("pay_state") ?? "";
  const price = Number(form.get("price"));
  if (!/^pa_[0-9a-f]{32}$/.test(orderId) || !mulNo) {
    console.error("[payapp/feedback] unknown order");
    return reply("SUCCESS"); // Not ours to retry.
  }
  const sb = serverSupabase();

  if (state === PAY_STATE.paid) {
    if (!Number.isSafeInteger(price) || price <= 0) return reply("FAIL", 400);
    const { data, error } = await sb.rpc("complete_payapp_order", { p_order_id: orderId, p_mul_no: mulNo, p_price: price, p_pay_type: form.get("pay_type") ?? null });
    if (error) {
      // A wrong price or a different payment is never retried into success; anything else is retried by PayApp.
      const final = /PRICE_MISMATCH|ORDER_NOT_FOUND|ORDER_ALREADY_PAID_OTHER|ORDER_NOT_PENDING|ADMIN_PLAN_ACTIVE/.test(error.message);
      // Only the DB code: the message may carry order or provider values.
      logFailure(final ? "payapp/feedback complete rejected" : "payapp/feedback complete failed", { code: error.code });
      return final ? reply("SUCCESS") : reply("FAIL", 500);
    }
    if (data === "needs_refund") {
      // Two windows paid while a pass was active: refund this one in full right away.
      const refund = await cancelPayment(config, mulNo, "이용 중인 플랜이 있어 결제를 자동 취소합니다.");
      if (!refund.ok) logFailure("payapp/feedback auto refund failed", "refund manually");
      else console.warn("[payapp/feedback] second pass refunded");
      return reply("SUCCESS");
    }
    if (data === "refund_pending") console.warn("[payapp/feedback] reconcile pending cancellation");
    return reply("SUCCESS");
  }
  // Any cancel or refund — full or partial — ends the pass and takes back its credits.
  if (PAY_STATE.canceled.has(state) || PAY_STATE.partialCancel.has(state)) {
    const { data, error } = await sb.rpc("cancel_payapp_order", { p_order_id: orderId, p_mul_no: mulNo, p_reason: form.get("cancelmemo") || `pay_state ${state}` });
    if (error) {
      logFailure("payapp/feedback cancel failed", { code: error.code });
      return /ORDER_NOT_FOUND|ORDER_ALREADY_PAID_OTHER/.test(error.message) ? reply("SUCCESS") : reply("FAIL", 500);
    }
    if (data === "paid_canceled") console.warn("[payapp/feedback] paid order canceled — plan and credits taken back");
    return reply("SUCCESS");
  }
  // 1 requested, 10 waiting for a deposit: nothing to grant yet.
  return reply("SUCCESS");
}
