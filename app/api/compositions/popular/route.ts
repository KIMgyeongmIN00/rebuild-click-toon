import { NextRequest, NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WINDOWS = ["realtime", "today", "week"] as const;

/**
 * Popular compositions (H4): top 10 by "이 구도로 만들기" in the window,
 * with the previous window's rank for ▲▼ and NEW. The page fills any
 * empty places with the editorial picks.
 */
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("window");
  const window = (WINDOWS as readonly string[]).includes(raw ?? "") ? raw! : "realtime";
  const { data, error } = await serverSupabase().rpc("popular_compositions", { p_window: window });
  if (error) {
    console.error("[compositions/popular]", error.message);
    return NextResponse.json({ items: [] });
  }
  const items = (data as { composition_key: string; uses: number; rank: number; previous_rank: number | null }[])
    .map((row) => ({ key: row.composition_key, uses: Number(row.uses), rank: row.rank, previousRank: row.previous_rank }));
  return NextResponse.json({ window, items }, { headers: { "Cache-Control": "public, max-age=30" } });
}
