import { NextRequest, NextResponse } from "next/server";
import { serverSupabase, signedUrls } from "@/lib/supabase/server";
import { toResultItem, UUID, type ResultRow } from "@/lib/server/feed";
import { THUMB_BUCKET } from "@/lib/server/saved-poses";
import { rerank, savedPoseFigures } from "@/lib/feed/popular";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WINDOWS = ["realtime", "today", "week"] as const;
const KINDS = ["pose", "result"] as const;
type SavedRow = { id: string; name: string; scope: string; data: unknown; thumb_path: string | null };

/**
 * Popular compositions (H4): top 10 by "이 구도로 만들기" in the window,
 * with the previous window's rank for ▲▼ and NEW. The page fills any
 * empty places with the editorial picks.
 */
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("window");
  const window = (WINDOWS as readonly string[]).includes(raw ?? "") ? raw! : "realtime";
  const rawKind = req.nextUrl.searchParams.get("kind");
  const kind = (KINDS as readonly string[]).includes(rawKind ?? "") ? rawKind! : "pose";
  // Poses (preset · duo · saved) and results are ranked separately.
  const { data, error } = await serverSupabase().rpc("popular_compositions_by_kind", { p_window: window, p_kind: kind });
  if (error) {
    console.error("[compositions/popular]", error.message);
    return NextResponse.json({ items: [] });
  }
  let items = (data as { composition_key: string; uses: number; rank: number; previous_rank: number | null }[])
    .map((row) => ({ key: row.composition_key, uses: Number(row.uses), rank: row.rank, previousRank: row.previous_rank }));
  // The ranking SQL (bootstrap/0011) counts only public items. The API checks again so a
  // pose or result made private since, or a database still on 0016, never shows; it then
  // ranks what is left so no place is empty.
  if (kind === "result" && items.length) {
    // Results carry their picture and figures; results made private since are dropped.
    const ids = items.map((item) => item.key.slice("result:".length)).filter((id) => UUID.test(id));
    const { data: rows } = ids.length
      ? await serverSupabase().from("generations").select("id,owner,pose,result_path,visibility,created_at,published_at")
        .in("id", ids).neq("visibility", "private").eq("status", "done").not("result_path", "is", null)
      : { data: [] };
    const byId = new Map((rows ?? []).map((row) => [row.id as string, row as ResultRow]));
    const resolved = await Promise.all(items.map(async (item) => {
      const row = byId.get(item.key.slice("result:".length));
      if (!row) return null;
      const result = await toResultItem(row, { uses: item.uses, likes: 0, liked: false, mine: false });
      return { ...item, result: { id: result.id, image: result.image, figures: result.figures, settings: result.settings } };
    }));
    items = rerank(resolved.filter((item) => item !== null));
  } else if (items.some((item) => item.key.startsWith("saved:"))) {
    // Public saved poses: name, silhouette, thumbnail. Never the owner, tags or description.
    const ids = items.flatMap((item) => item.key.startsWith("saved:") ? [item.key.slice("saved:".length)] : []).filter((id) => UUID.test(id));
    const { data: rows } = ids.length
      ? await serverSupabase().from("saved_poses").select("id,name,scope,data,thumb_path")
        .in("id", ids).is("deleted_at", null).neq("visibility", "private")
      : { data: [] };
    const byId = new Map((rows ?? []).map((row) => [row.id as string, row as SavedRow]));
    // One signing request for all thumbnails (each request is a Worker subrequest).
    const thumbs = await signedUrls(THUMB_BUCKET, (rows ?? []).map((row) => row.thumb_path as string | null)).catch(() => new Map<string, string | null>());
    const resolved = items.map((item) => {
      if (!item.key.startsWith("saved:")) return item;
      const row = byId.get(item.key.slice("saved:".length));
      if (!row) return null;
      const image = row.thumb_path ? thumbs.get(row.thumb_path) ?? null : null;
      return { ...item, saved: { id: row.id, name: row.name, image, figures: savedPoseFigures(row.scope, row.data) } };
    });
    items = rerank(resolved.filter((item) => item !== null));
  }
  return NextResponse.json({ window, kind, items }, { headers: { "Cache-Control": "private, max-age=30" } });
}
