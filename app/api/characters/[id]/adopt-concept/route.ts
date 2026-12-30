import { NextRequest, NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { adoptConcept } from "@/lib/server/character-drafts";
import { conceptJobOf } from "@/lib/characters/concept-job";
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
      .select("id, character_id, owner, status, result_path, pose")
      .eq("id", generationId)
      .eq("owner", user.id)
      .eq("character_id", id)
      .maybeSingle();
    if (genRes.error) throw genRes.error;
    if (!genRes.data || genRes.data.status !== "done" || !genRes.data.result_path || conceptJobOf(genRes.data.pose)?.mode === "views")
      return NextResponse.json(
        { error: FRIENDLY.conceptNotReady },
        { status: 400 },
      );

    const refPath = await adoptConcept(sb, user.id, charRes.data, { id: genRes.data.id, result_path: genRes.data.result_path });
    if (!refPath) return NextResponse.json({ error: "not found" }, { status: 404 });
    return NextResponse.json({ ok: true, ref_path: refPath });
  } catch (e) {
    logFailure("characters/:id/adopt-concept", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
      { status: 500 },
    );
  }
}
