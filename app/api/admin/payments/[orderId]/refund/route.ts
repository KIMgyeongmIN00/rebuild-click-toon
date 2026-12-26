import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdmin } from "@/lib/auth/admin";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { cancelPayment, payAppConfig } from "@/lib/payments/payapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Operator refund of a PayApp order. Without an amount it refunds what the refund policy
 * gives today (payapp_refund_quote: full within 7 days if unused, otherwise price x remaining
 * credits / granted credits). PayApp's cancel feedback then takes back the plan and credits.
 */
export async function POST(req: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const user = await getSessionUser();
  if (!isAdmin(user)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const config = payAppConfig();
  if (!config) return NextResponse.json({ error: "PayApp 키가 설정되지 않았어요." }, { status: 503 });
  const { orderId } = await params;
  const parsed = z.object({ amount: z.number().int().positive().optional(), memo: z.string().trim().min(1).max(100) }).strict()
    .safeParse(await req.json().catch(() => null));
  if (!/^pa_[0-9a-f]{32}$/.test(orderId) || !parsed.success) return NextResponse.json({ error: "환불 사유와 금액을 확인해 주세요." }, { status: 400 });
  const sb = serverSupabase();
  const order = await sb.from("payment_orders").select("order_id,amount,status,payment_key").eq("order_id", orderId).eq("provider", "payapp").maybeSingle();
  if (!order.data?.payment_key || !["paid", "failed"].includes(order.data.status)) return NextResponse.json({ error: "환불할 수 있는 결제가 아니에요." }, { status: 409 });
  const quote = order.data.status === "paid" ? (await sb.rpc("payapp_refund_quote", { p_order_id: orderId })).data as { refund: number } | null : { refund: order.data.amount };
  const amount = parsed.data.amount ?? quote?.refund ?? 0;
  if (amount <= 0 || amount > order.data.amount) return NextResponse.json({ error: "환불 금액이 올바르지 않아요.", quote }, { status: 400 });
  const result = await cancelPayment(config, order.data.payment_key, parsed.data.memo, amount < order.data.amount ? amount : undefined);
  console.info("[admin/payments refund]", { orderId, amount, ok: result.ok, message: result.message });
  // Keeps the amount the operator chose next to PayApp's own notices.
  const recorded = await sb.rpc("record_payapp_notice", { p_order_id: orderId, p_mul_no: order.data.payment_key, p_orig_mul_no: null,
    p_state: "admin_refund", p_price: amount, p_outcome: `${result.ok ? "requested" : "refused"}: ${parsed.data.memo}` });
  if (recorded.error) console.error("[admin/payments refund] record failed", recorded.error.code);
  if (!result.ok) return NextResponse.json({ error: `페이앱 취소 실패: ${result.message || "알 수 없는 오류"}` }, { status: 502 });
  return NextResponse.json({ ok: true, amount, note: "페이앱 취소 통보가 오면 플랜과 남은 크레딧이 회수됩니다." });
}
