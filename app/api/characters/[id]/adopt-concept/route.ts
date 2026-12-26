import { NextRequest, NextResponse } from "next/server";
import { nanoid } from "nanoid";
import {
  REF_BUCKET,
  RESULT_BUCKET,
  serverSupabase,
} from "@/lib/supabase/server";
import { downloadImage, uploadImage } from "@/lib/storage/images";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { getSessionUser } from "@/lib/supabase/session";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 완성된 컨셉아트(generation 결과)를 캐릭터 대표 이미지(ref)로 채택.
// body: { generationId }
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
    const { id } = await ctx.params;
    const body = await req.json();
    const generationId = String(body.generationId ?? "");
    if (!generationId)
      return NextResponse.json(
        { error: FRIENDLY.badRequest },
        { status: 400 },
      );

    const sb = serverSupabase();
    const charRes = await sb
      .from("characters")
      .select("id, ref_path")
      .eq("id", id)
      .eq("owner", user.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (charRes.error) throw charRes.error;
    if (!charRes.data)
      return NextResponse.json({ error: "not found" }, { status: 404 });

    const genRes = await sb
      .from("generations")
      .select("id, character_id, owner, status, result_path")
      .eq("id", generationId)
      .eq("owner", user.id)
      .eq("character_id", id)
      .maybeSingle();
    if (genRes.error) throw genRes.error;
    if (!genRes.data || genRes.data.status !== "done" || !genRes.data.result_path)
      return NextResponse.json(
        { error: FRIENDLY.conceptNotReady },
        { status: 400 },
      );

    // 결과(results 버킷) → refs 버킷 복사 후 대표 이미지 교체
    const dl = await downloadImage(RESULT_BUCKET, genRes.data.result_path);
    if (dl.error || !dl.data)
      throw dl.error ?? new Error("result download failed");
    const buf = Buffer.from(await dl.data.arrayBuffer());
    const mime = dl.data.type || "image/png";
    const prefix = charRes.data.ref_path.split("/")[0];
    const newRefPath = `${prefix}/concept-${generationId.slice(0, 8)}-${nanoid(12)}.png`;
    const up = await uploadImage(REF_BUCKET, newRefPath, buf, { contentType: mime, upsert: false });
    if (up.error) throw up.error;

    const upd = await sb
      .from("characters")
      .update({
        ref_path: newRefPath,
        thumb_path: null, // 이전 러프 썸네일 무효화 (ref로 대체 표시)
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("owner", user.id)
      .is("deleted_at", null)
      .select("id");
    if (upd.error) throw upd.error;
    if (!upd.data?.length)
      return NextResponse.json({ error: "not found" }, { status: 404 });

    await sb.from("character_assets").insert({
      character_id: id,
      owner: user.id,
      kind: "front",
      path: newRefPath,
      sort: 1,
    });

    return NextResponse.json({ ok: true, ref_path: newRefPath });
  } catch (e) {
    logFailure("characters/:id/adopt-concept", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
      { status: 500 },
    );
  }
}
