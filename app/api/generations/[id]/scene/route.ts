import { NextRequest, NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { resumeCharacterIds, resumeSnapshot } from "@/lib/pose/resume-scene";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { sharedCharacters } from "@/lib/server/character-access";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 내 작품의 "작업실에서 이어하기"(QA-12): 본인 생성 기록의 입력 장면만 읽어 돌려준다.
 * 읽기 전용 — 생성·재시도·차감·작업 등록을 하지 않고 행도 바꾸지 않는다.
 * 다른 사람의 기록은 존재 여부를 드러내지 않도록 404.
 */
export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    if (!UUID.test(id))
      return NextResponse.json({ error: "not found" }, { status: 404 });
    const sb = serverSupabase();
    const res = await sb
      .from("generations")
      .select("id,owner,kind,status,pose,extra_prompt")
      .eq("id", id)
      .eq("owner", user.id)
      .maybeSingle();
    if (res.error) throw res.error;
    // Only finished works are in 내 작품; queued or failed rows are not offered.
    if (!res.data || res.data.owner !== user.id || res.data.status !== "done")
      return NextResponse.json({ error: "not found" }, { status: 404 });

    // Only characters the member may use now: their own and saved shared ones. Others are left unassigned.
    const ids = resumeCharacterIds(res.data.pose);
    const live = new Set<string>();
    if (ids.length) {
      const chars = await sb.from("characters").select("id")
        .eq("owner", user.id).in("id", ids).is("deleted_at", null);
      if (chars.error) throw chars.error;
      for (const c of chars.data ?? []) live.add(c.id);
      for (const c of await sharedCharacters(sb, user.id, ids.filter((id) => !live.has(id)))) live.add(c.id);
    }
    const result = resumeSnapshot(res.data, live);
    if (!result.ok)
      return NextResponse.json({ error: "scene unavailable", code: result.code }, { status: 409 });
    return NextResponse.json({ scene: result.snapshot });
  } catch (e) {
    logFailure("generations/:id/scene", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
      { status: 500 },
    );
  }
}
