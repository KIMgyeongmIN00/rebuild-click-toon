import { NextRequest, NextResponse } from "next/server";
import {
  RESULT_BUCKET,
  serverSupabase,
  signedUrl,
} from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    const sb = serverSupabase();
    const res = await sb
      .from("generations")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (res.error) throw res.error;
    if (!res.data || res.data.owner !== user.id)
      return NextResponse.json({ error: "not found" }, { status: 404 });
    const gen = res.data;
    // 완료 + 결과 경로가 있을 때만 서명 URL 발급 (queued/processing/failed은 null).
    const url =
      gen.status === "done" && gen.result_path
        ? await signedUrl(RESULT_BUCKET, gen.result_path)
        : null;
    // 정책 원장은 생성 결과가 삭제되어도 남아 있어 재시도 횟수가 복구되지 않는다.
    const event = await sb.from("generation_policy_events")
      .select("root_id,character_snapshot")
      .eq("owner", user.id).eq("generation_id", id).maybeSingle();
    // The application can be started before the policy migration is applied.
    // In that case keep existing result polling usable, without offering retry.
    if (event.error && ["PGRST205", "42P01"].includes(event.error.code)) {
      return NextResponse.json({ generation: gen, result_url: url, retryRootId: null, retryRemaining: 0, retryAvailable: false });
    }
    if (event.error) throw event.error;
    const rootId = event.data?.root_id ?? null;
    let retryRemaining = 0;
    if (rootId && event.data?.character_snapshot != null) {
      const count = await sb.from("generation_policy_events")
        .select("generation_id", { count: "exact", head: true })
        .eq("owner", user.id).eq("root_id", rootId).eq("event_kind", "quality_retry");
      if (count.error) throw count.error;
      retryRemaining = Math.max(0, 2 - (count.count ?? 0));
    }
    return NextResponse.json({
      generation: gen,
      result_url: url,
      retryRootId: rootId,
      retryRemaining,
      retryAvailable: gen.status === "done" && retryRemaining > 0,
    });
  } catch (e) {
    console.error("[generations/:id]", e);
    return NextResponse.json(
      { error: "내부 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    const sb = serverSupabase();
    const res = await sb
      .from("generations")
      .select("result_path,owner")
      .eq("id", id)
      .maybeSingle();
    if (res.error) throw res.error;
    if (!res.data || res.data.owner !== user.id)
      return NextResponse.json({ error: "not found" }, { status: 404 });
    if (res.data.result_path)
      await sb.storage.from(RESULT_BUCKET).remove([res.data.result_path]);
    const del = await sb.from("generations").delete().eq("id", id);
    if (del.error) throw del.error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[generations/:id]", e);
    return NextResponse.json(
      { error: "내부 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}
