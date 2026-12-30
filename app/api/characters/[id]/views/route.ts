import { ALLOWED_MIME, MAX_BYTES } from "@/lib/storage/character-upload";
import { NextRequest, NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { REF_BUCKET, serverSupabase } from "@/lib/supabase/server";
import { removeImages, uploadImage } from "@/lib/storage/images";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { getSessionUser } from "@/lib/supabase/session";
import { isPendingRef } from "@/lib/characters/concept-job";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 확인을 마친 옆·뒤 그림을 캐릭터에 붙인다. FormData: side(File), back(File). 생성하지 않으므로 횟수를 쓰지 않는다.
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
    const { id } = await ctx.params;
    const form = await req.formData();
    const views: { kind: "side" | "back"; file: File }[] = [];
    for (const kind of ["side", "back"] as const) {
      const f = form.get(kind);
      if (!(f instanceof File) || f.size === 0) return NextResponse.json({ error: FRIENDLY.characterImageRequired }, { status: 400 });
      if (!ALLOWED_MIME.includes(f.type)) return NextResponse.json({ error: FRIENDLY.imageType }, { status: 400 });
      if (f.size > MAX_BYTES) return NextResponse.json({ error: FRIENDLY.imageTooLarge }, { status: 400 });
      views.push({ kind, file: f });
    }

    const sb = serverSupabase();
    const found = await sb.from("characters").select("id,ref_path").eq("id", id).eq("owner", user.id).is("deleted_at", null).maybeSingle();
    if (found.error) throw found.error;
    if (!found.data || isPendingRef(found.data.ref_path)) return NextResponse.json({ error: "not found" }, { status: 404 });

    const prefix = found.data.ref_path.split("/")[0];
    const rows: { character_id: string; owner: string; kind: string; path: string; sort: number }[] = [];
    try {
      for (const { kind, file } of views) {
        const path = `${prefix}/${kind}-${nanoid(12)}.${file.type.split("/")[1].replace("jpeg", "jpg")}`;
        const up = await uploadImage(REF_BUCKET, path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
        if (up.error) throw up.error;
        rows.push({ character_id: id, owner: user.id, kind, path, sort: 0 });
      }
      // The newest picture of a side is the one in use (lib/generation/character-views.ts).
      const added = await sb.from("character_assets").insert(rows);
      if (added.error) throw added.error;
    } catch (error) {
      await removeImages(REF_BUCKET, rows.map(({ path }) => path));
      throw error;
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    logFailure("characters/:id/views", e);
    return NextResponse.json({ error: FRIENDLY.internal }, { status: 500 });
  }
}
