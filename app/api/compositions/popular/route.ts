import { NextRequest, NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { toResultItem, type ResultRow } from "@/lib/server/feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WINDOWS = ["realtime", "today", "week"] as const;
const KINDS = ["pose", "result"] as const;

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
  if (kind === "result" && items.length) {
    // Results carry their picture and figures; results made private since are dropped.
    const ids = items.map((item) => item.key.slice("result:".length));
    const { data: rows } = await serverSupabase().from("generations").select("id,owner,pose,result_path,visibility,created_at,published_at")
      .in("id", ids).neq("visibility", "private").eq("status", "done");
    const byId = new Map((rows ?? []).map((row) => [row.id as string, row as ResultRow]));
    const resolved = await Promise.all(items.map(async (item) => {
      const row = byId.get(item.key.slice("result:".length));
      if (!row) return null;
      const result = await toResultItem(row, { uses: item.uses, likes: 0, liked: false, mine: false });
      return { ...item, result: { id: result.id, image: result.image, figures: result.figures, settings: result.settings } };
    }));
    items = resolved.filter((item) => item !== null);
  }
  return NextResponse.json({ window, kind, items }, { headers: { "Cache-Control": "private, max-age=30" } });
}
