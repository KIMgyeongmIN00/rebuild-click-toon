import { NextRequest, NextResponse } from "next/server";
import {
  RESULT_BUCKET,
  serverSupabase,
} from "@/lib/supabase/server";
import { imageUrl, removeImages } from "@/lib/storage/images";
import { getSessionUser } from "@/lib/supabase/session";
import { resultThumbPath } from "@/lib/server/result-images";
import { MAX_FIGURES } from "@/types/pose";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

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
    // 완료 + 결과 경로가 있을 때만 이미지 URL 제공 (queued/processing/failed은 null).
    const url =
      gen.status === "done" && gen.result_path
        ? await imageUrl(RESULT_BUCKET, gen.result_path)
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
      retryAvailable: gen.status === "done" && retryRemaining > 0 &&
        (!Array.isArray(gen.pose?.figures) || gen.pose.figures.length <= MAX_FIGURES),
    });
  } catch (e) {
    logFailure("generations/:id", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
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
    // Check ownership and terminal status in the DELETE itself, so a concurrent
    // state change cannot free an active job's slot between a read and a write.
    const del = await sb
      .from("generations")
      .delete()
      .eq("id", id)
      .eq("owner", user.id)
      .in("status", ["done", "failed"])
      .select("result_path")
      .maybeSingle();
    if (del.error) throw del.error;
    if (!del.data) {
      const active = await sb.from("generations").select("id")
        .eq("id", id).eq("owner", user.id).maybeSingle();
      if (active.error) throw active.error;
      if (active.data)
        return NextResponse.json({ error: FRIENDLY.deleteInProgress, code: "GENERATION_IN_PROGRESS" }, { status: 409 });
      return NextResponse.json({ error: "not found" }, { status: 404 });
    }
    if (del.data.result_path) {
      // The row deletion has committed. A storage failure cannot roll it back;
      // log it without implying that retrying this DELETE can restore the row.
      try {
        const cleanup = await removeImages(RESULT_BUCKET, [del.data.result_path, resultThumbPath(user.id, id)]);
        if (cleanup.error) logFailure("generations/:id cleanup", cleanup.error);
      } catch (error) {
        logFailure("generations/:id cleanup", error);
      }
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    logFailure("generations/:id", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
      { status: 500 },
    );
  }
}
