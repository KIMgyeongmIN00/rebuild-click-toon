import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdmin } from "@/lib/auth/admin";
import { logFailure } from "@/lib/server/log";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const value = z.number().int().min(0).max(10_000_000);
const body = z.object({ key: z.string().min(1).max(60), from: value, to: value }).strict();

/** Changes one policy value. The database checks the key, the range and that `from` is still current, and logs it. */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user || !isAdmin(user)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "바꿀 값을 확인해 주세요." }, { status: 400 });
  const { key, from, to } = parsed.data;
  const { error } = await serverSupabase().rpc("change_service_policy", { p_admin: user.id, p_key: key, p_from: from, p_to: to });
  if (!error) return NextResponse.json({ ok: true });
  if (error.message.includes("POLICY_CHANGED")) return NextResponse.json({ error: "그 사이 값이 바뀌었어요. 새로고침한 뒤 다시 확인해 주세요." }, { status: 409 });
  if (error.code === "23514") return NextResponse.json({ error: "넣을 수 있는 범위를 벗어났어요." }, { status: 400 });
  if (error.message.includes("INVALID_POLICY")) return NextResponse.json({ error: "바꿀 수 없는 항목이에요." }, { status: 400 });
  logFailure("admin policy", error);
  return NextResponse.json({ error: "저장하지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 503 });
}
