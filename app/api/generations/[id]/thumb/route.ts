import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { RESULT_BUCKET, serverSupabase } from "@/lib/supabase/server";
import { uploadImage } from "@/lib/storage/images";
import { UUID } from "@/lib/server/feed";
import { decodeResultThumb, resultThumbPath } from "@/lib/server/result-images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stores the list thumbnail of one of my finished results, made by the browser
 * from the original (the Worker cannot afford to decode images). Written once:
 * an existing thumbnail is kept. Only the owner's own lists show it.
 */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => null) as { thumb?: unknown } | null;
  const bytes = decodeResultThumb(body?.thumb);
  if (!UUID.test(id) || !bytes) return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });

  const sb = serverSupabase();
  const gen = await sb.from("generations").select("id").eq("id", id).eq("owner", user.id).eq("status", "done").maybeSingle();
  if (gen.error) {
    console.error("[generations thumb]", gen.error.message);
    return NextResponse.json({ error: "내부 오류가 발생했습니다." }, { status: 500 });
  }
  if (!gen.data) return NextResponse.json({ error: "not found" }, { status: 404 });

  const up = await uploadImage(RESULT_BUCKET, resultThumbPath(user.id, id), bytes, {
    contentType: "image/webp", upsert: false, cacheControl: "31536000",
  });
  // Already there (another tab got first) is fine.
  if (up.error && !/exists|duplicate/i.test(up.error.message)) {
    console.error("[generations thumb] upload", up.error.message);
    return NextResponse.json({ error: "썸네일을 저장하지 못했어요." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
