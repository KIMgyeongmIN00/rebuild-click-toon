import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import type { CreditStatus } from "@/lib/quota";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 로그인한 회원의 플랜과 크레딧(무료·유료). 인증되지 않은 요청은 이용할 수 없다.
export async function GET() {
  const user = await getSessionUser();
  if (!user)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data, error } = await serverSupabase().rpc("credit_status", { p_owner: user.id });
  if (error || !data) {
    logFailure("quota", error);
    return NextResponse.json({ error: FRIENDLY.usageLoad }, { status: 503 });
  }
  return NextResponse.json(data as CreditStatus, { headers: { "Cache-Control": "no-store" } });
}
