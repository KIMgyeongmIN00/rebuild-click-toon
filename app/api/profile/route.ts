import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { authorOf, myCreatorRow } from "@/lib/server/creators";
import { checkNickname, NICKNAME_MESSAGES, type MyProfile } from "@/lib/feed/creator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAVAILABLE = { error: "프로필을 불러오지 못했어요. 잠시 후 다시 시도해 주세요." };

/** My public profile for 마이페이지 > 프로필 (made on first visit). */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const row = await myCreatorRow(user.id);
  if (!row) return NextResponse.json(UNAVAILABLE, { status: 503 });
  const body: MyProfile = { author: authorOf(row), nickname: row.nickname };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}

/**
 * Sets or clears my nickname: { nickname: string | null }. Checked here (length, characters,
 * reserved words, blocklist) and unique without case by the DB index (0012).
 */
export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null) as { nickname?: unknown } | null;
  if (!body || typeof body !== "object" || !("nickname" in body) || Object.keys(body).length !== 1) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  let nickname: string | null = null;
  if (body.nickname !== null) {
    const checked = checkNickname(body.nickname);
    if (!checked.ok) return NextResponse.json({ error: NICKNAME_MESSAGES[checked.code], code: checked.code }, { status: 400 });
    nickname = checked.nickname;
  }
  const row = await myCreatorRow(user.id);
  if (!row) return NextResponse.json(UNAVAILABLE, { status: 503 });
  const { data, error } = await serverSupabase().from("creator_profiles").update({ nickname })
    .eq("user_id", user.id).select("user_id,public_id,nickname,avatar_path").single();
  if (error) {
    if (error.code === "23505") return NextResponse.json({ error: NICKNAME_MESSAGES.NICKNAME_TAKEN, code: "NICKNAME_TAKEN" }, { status: 409 });
    console.error("[profile] nickname", error.message);
    return NextResponse.json({ error: "닉네임을 저장하지 못했어요." }, { status: 500 });
  }
  const result: MyProfile = { author: authorOf(data), nickname: data.nickname };
  return NextResponse.json(result);
}
