import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth/admin";
import { logFailure } from "@/lib/server/log";
import { storedImagePage } from "@/lib/server/stored-images";
import { parseStoredImageCursor, parseStoredImageKind } from "@/lib/storage/stored-images";
import { getSessionUser } from "@/lib/supabase/session";

export const dynamic = "force-dynamic";

/** One page of every stored image: `?kind=` narrows it, `?cursor=` is the last page's `next`. */
export async function GET(req: Request) {
  if (!isAdmin(await getSessionUser())) return NextResponse.json({ error: "not found" }, { status: 404 });
  const params = new URL(req.url).searchParams;
  const kind = parseStoredImageKind(params.get("kind"));
  const cursor = params.get("cursor");
  const after = cursor ? parseStoredImageCursor(cursor) : null;
  if ((params.get("kind") && !kind) || (cursor && !after)) return NextResponse.json({ error: "주소를 확인해 주세요." }, { status: 400 });
  try {
    return NextResponse.json(await storedImagePage(kind, after), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    logFailure("admin images", error);
    return NextResponse.json({ error: "이미지 목록을 불러오지 못했어요." }, { status: 503 });
  }
}
