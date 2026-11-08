import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { isBetaUnlimited } from "@/lib/quota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 로그인한 가입자의 베타 이용 정책. 인증되지 않은 요청은 이용할 수 없다.
export async function GET() {
  const user = await getSessionUser();
  if (!user)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ unlimited: isBetaUnlimited(user) });
}
