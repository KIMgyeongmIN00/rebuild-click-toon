import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { AVATAR_BUCKET, authorOf, myCreatorRow, randomHex } from "@/lib/server/creators";
import { decodeAvatar } from "@/lib/server/avatar-image";
import type { MyProfile } from "@/lib/feed/creator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAVAILABLE = { error: "프로필을 불러오지 못했어요. 잠시 후 다시 시도해 주세요." };

async function removeOld(path: string | null) {
  if (!path) return;
  const removed = await serverSupabase().storage.from(AVATAR_BUCKET).remove([path]);
  // A leftover file is only unused storage: the profile no longer points at it.
  if (removed.error) console.error("[profile avatar] remove", removed.error.message);
}

/**
 * Sets my profile picture: { image: data URL }. The browser crops it to a 256px square;
 * the server accepts only WebP/JPEG bytes, checks size and dimensions and strips metadata
 * (lib/server/avatar-image.ts). Stored as avatars/<public_id>/<random>.<ext>.
 */
export async function PUT(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null) as { image?: unknown } | null;
  const image = decodeAvatar(body?.image);
  if (!image) return NextResponse.json({ error: "100KB 이하의 사진만 쓸 수 있어요. 다른 사진으로 시도해 주세요.", code: "AVATAR_INVALID" }, { status: 400 });
  const row = await myCreatorRow(user.id);
  if (!row) return NextResponse.json(UNAVAILABLE, { status: 503 });

  const sb = serverSupabase();
  const previous = row.avatar_path;
  const path = `${row.public_id}/${randomHex(8)}.${image.ext}`;
  const up = await sb.storage.from(AVATAR_BUCKET).upload(path, image.bytes, { contentType: image.type, upsert: false, cacheControl: "86400" });
  if (up.error) {
    console.error("[profile avatar] upload", up.error.message);
    return NextResponse.json({ error: "사진을 저장하지 못했어요." }, { status: 500 });
  }
  const { data, error } = await sb.from("creator_profiles").update({ avatar_path: path })
    .eq("user_id", user.id).select("user_id,public_id,nickname,avatar_path").single();
  if (error) {
    console.error("[profile avatar] save", error.message);
    await removeOld(path);
    return NextResponse.json({ error: "사진을 저장하지 못했어요." }, { status: 500 });
  }
  await removeOld(previous);
  const result: MyProfile = { author: authorOf(data), nickname: data.nickname };
  return NextResponse.json(result);
}

/** Removes my profile picture. */
export async function DELETE() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const row = await myCreatorRow(user.id);
  if (!row) return NextResponse.json(UNAVAILABLE, { status: 503 });
  const previous = row.avatar_path;
  const { data, error } = await serverSupabase().from("creator_profiles").update({ avatar_path: null })
    .eq("user_id", user.id).select("user_id,public_id,nickname,avatar_path").single();
  if (error) {
    console.error("[profile avatar] clear", error.message);
    return NextResponse.json({ error: "사진을 지우지 못했어요." }, { status: 500 });
  }
  await removeOld(previous);
  const result: MyProfile = { author: authorOf(data), nickname: data.nickname };
  return NextResponse.json(result);
}
