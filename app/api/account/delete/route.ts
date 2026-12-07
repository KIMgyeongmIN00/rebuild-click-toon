import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Delete the account and record its object cleanup atomically. QStash removes files afterward. */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = z.object({ confirm: z.literal("탈퇴"), acceptLoss: z.boolean().optional() }).strict().safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "확인 문구로 '탈퇴'를 입력해 주세요." }, { status: 400 });

  const { data, error } = await serverSupabase().rpc("delete_account_v2", {
    p_owner: user.id,
    p_accept_loss: parsed.data.acceptLoss === true,
  });
  if (data === "active_pass" && !error) {
    return NextResponse.json({ error: "이용 중인 이용권이 있어요. 탈퇴하면 남은 크레딧과 이용권이 사라져요. 환불을 원하면 먼저 요청해 주세요.", code: "ACTIVE_PASS" }, { status: 409 });
  }
  // A concurrent request for the authenticated user may already have deleted the account.
  if (error || (data !== "deleted" && data !== "missing")) {
    console.error("[account/delete] database operation failed", error?.code);
    return NextResponse.json({ error: "탈퇴를 마치지 못했어요. 잠시 후 다시 시도하거나 문의해 주세요." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
