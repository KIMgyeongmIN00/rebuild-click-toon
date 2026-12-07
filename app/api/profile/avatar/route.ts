import { NextResponse } from "next/server";
import { removeImages, uploadImage } from "@/lib/storage/images";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { AVATAR_BUCKET, authorOf, myCreatorRow, randomHex, type CreatorRow } from "@/lib/server/creators";
import { decodeAvatar } from "@/lib/server/avatar-image";
import type { MyProfile } from "@/lib/feed/creator";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAVAILABLE = { error: FRIENDLY.profileLoad };

const PROFILE_FIELDS = "user_id,public_id,nickname,avatar_path";
const MAX_SWAP_ATTEMPTS = 4;

async function removeUnused(path: string | null) {
  if (!path) return;
  try {
    const { error } = await removeImages(AVATAR_BUCKET, [path]);
    if (error) console.error("[profile avatar] object cleanup failed");
  } catch {
    console.error("[profile avatar] object cleanup failed");
  }
}

/** Update only if the previous path still matches, then remove the exact object we replaced. */
async function swapAvatar(row: CreatorRow, path: string | null): Promise<CreatorRow | null> {
  const sb = serverSupabase();
  let previous = row.avatar_path;
  for (let attempt = 0; attempt < MAX_SWAP_ATTEMPTS; attempt++) {
    const update = sb.from("creator_profiles").update({ avatar_path: path }).eq("user_id", row.user_id);
    const compare = previous === null ? update.is("avatar_path", null) : update.eq("avatar_path", previous);
    const { data, error } = await compare.select(PROFILE_FIELDS).maybeSingle();
    if (error) {
      console.error("[profile avatar] save failed", error.code);
      // Constraint and permission errors reject the update before commit. Keep the object
      // if the outcome is unknown, e.g. the connection failed after the update committed.
      if (/^(?:22[0-9A-Z]{3}|23[0-9A-Z]{3}|42501)$/.test(error.code)) await removeUnused(path);
      return null;
    }
    if (data) {
      await removeUnused(previous);
      return data;
    }
    if (attempt === MAX_SWAP_ATTEMPTS - 1) break;
    const current = await sb.from("creator_profiles").select("avatar_path").eq("user_id", row.user_id).maybeSingle();
    if (current.error || !current.data) break;
    previous = current.data.avatar_path;
  }

  await removeUnused(path);
  return null;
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
  if (!image) return NextResponse.json({ error: FRIENDLY.avatarInvalid, code: "AVATAR_INVALID" }, { status: 400 });
  const row = await myCreatorRow(user.id);
  if (!row) return NextResponse.json(UNAVAILABLE, { status: 503 });

  const path = `${row.public_id}/${randomHex(8)}.${image.ext}`;
  const up = await uploadImage(AVATAR_BUCKET, path, image.bytes, { contentType: image.type, upsert: false, cacheControl: "86400" });
  if (up.error) {
    console.error("[profile avatar] upload failed");
    return NextResponse.json({ error: FRIENDLY.avatarSave }, { status: 500 });
  }
  const data = await swapAvatar(row, path);
  if (!data) return NextResponse.json({ error: FRIENDLY.avatarSave }, { status: 500 });
  const result: MyProfile = { author: authorOf(data), nickname: data.nickname };
  return NextResponse.json(result);
}

/** Removes my profile picture. */
export async function DELETE() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const row = await myCreatorRow(user.id);
  if (!row) return NextResponse.json(UNAVAILABLE, { status: 503 });
  const data = await swapAvatar(row, null);
  if (!data) return NextResponse.json({ error: FRIENDLY.avatarDelete }, { status: 500 });
  const result: MyProfile = { author: authorOf(data), nickname: data.nickname };
  return NextResponse.json(result);
}
