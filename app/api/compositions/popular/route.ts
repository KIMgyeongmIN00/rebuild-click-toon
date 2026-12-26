// [현재 미사용 · 추후 사용] 2026-12-26부터 이 API를 부르는 화면이 없다(홈의 인기 순위를 뺐다).
// 다시 쓸 예정이라 API와 DB 함수 popular_by_likes를 유지한다. 화면은 components/home/popular-poses.tsx.

import { NextRequest, NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { publicTitles, resultScene, UUID } from "@/lib/server/feed";
import { rerank, savedPoseFigures, type RankedEntry } from "@/lib/feed/popular";
import { publicImageUrl } from "@/lib/feed/public-images";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WINDOWS = ["realtime", "today", "week"] as const;
const KINDS = ["pose", "result"] as const;
type SavedRow = { id: string; name: string; scope: string; data: unknown; thumb_path: string | null };
type RankRow = { composition_key: string; likes: number | string; rank: number; previous_rank: number | null };
type ResultRow = { id: string; pose: unknown };

/** Likes given in the window (bootstrap/0011). */
async function rankRows(window: string, kind: string): Promise<RankedEntry[] | null> {
  const { data, error } = await serverSupabase().rpc("popular_by_likes", { p_window: window, p_kind: kind });
  if (error) {
    logFailure("compositions/popular", error);
    return null;
  }
  return ((data ?? []) as RankRow[]).map((row) => ({
    key: row.composition_key, likes: Number(row.likes), rank: row.rank, previousRank: row.previous_rank,
  }));
}

/**
 * Popular compositions (H4): the top 10 public saved poses (자세) or public results (결과)
 * by likes given in the window, with the previous window's rank for ▲▼ and NEW.
 * Editorial presets and duos cannot be liked; the page shows them unranked in empty places.
 */
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("window");
  const window = (WINDOWS as readonly string[]).includes(raw ?? "") ? raw! : "realtime";
  const rawKind = req.nextUrl.searchParams.get("kind");
  const kind = (KINDS as readonly string[]).includes(rawKind ?? "") ? rawKind! : "pose";
  const ranked = await rankRows(window, kind);
  if (!ranked) return NextResponse.json({ items: [] });
  let items = ranked;
  // Recheck visibility after the ranking query, then close any gaps in the ranks.
  if (kind === "result" && items.length) {
    // Results carry their picture and figures; results made private since are dropped.
    const ids = items.map((item) => item.key.slice("result:".length)).filter((id) => UUID.test(id));
    const { data: rows } = ids.length
      ? await serverSupabase().from("generations").select("id,pose")
        .in("id", ids).neq("visibility", "private").eq("status", "done").not("result_path", "is", null)
      : { data: [] };
    const byId = new Map((rows ?? []).map((row) => [row.id as string, row as ResultRow]));
    const titles = await publicTitles([...byId.keys()]);
    const resolved = items.map((item) => {
      const row = byId.get(item.key.slice("result:".length));
      if (!row) return null;
      const { figures, settings } = resultScene(row.pose);
      return { ...item, result: { id: row.id, image: publicImageUrl("result", row.id), figures, settings, title: titles.get(row.id) ?? null } };
    });
    items = rerank(resolved.filter((item) => item !== null));
  } else if (items.some((item) => item.key.startsWith("saved:"))) {
    // Public saved poses: name, silhouette, thumbnail. Never the owner, tags or description.
    const ids = items.flatMap((item) => item.key.startsWith("saved:") ? [item.key.slice("saved:".length)] : []).filter((id) => UUID.test(id));
    const { data: rows } = ids.length
      ? await serverSupabase().from("saved_poses").select("id,name,scope,data,thumb_path")
        .in("id", ids).is("deleted_at", null).neq("visibility", "private")
      : { data: [] };
    const byId = new Map((rows ?? []).map((row) => [row.id as string, row as SavedRow]));
    const resolved = items.map((item) => {
      if (!item.key.startsWith("saved:")) return item;
      const row = byId.get(item.key.slice("saved:".length));
      if (!row) return null;
      // The public image route, not a signed URL: the thumbnail path holds the owner's auth id.
      const image = row.thumb_path ? publicImageUrl("saved", row.id) : null;
      return { ...item, saved: { id: row.id, name: row.name, image, figures: savedPoseFigures(row.scope, row.data) } };
    });
    items = rerank(resolved.filter((item) => item !== null));
  }
  return NextResponse.json({ window, kind, items }, { headers: { "Cache-Control": "private, max-age=30" } });
}
