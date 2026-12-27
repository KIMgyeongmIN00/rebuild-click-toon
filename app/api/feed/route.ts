import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { cursorTime } from "@/lib/server/feed";
import { feedPage } from "@/lib/server/feed-page";
import { rankedOffset, type FeedSort } from "@/lib/feed/pagination";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SORTS = ["popular", "rising", "latest"] as const;

/**
 * The home feed (H5): public results and public saved poses in one ranking
 * (인기 / 급상승 / 최신), with like counts and whether I liked each.
 */
export async function GET(req: NextRequest) {
  const rawSort = req.nextUrl.searchParams.get("sort");
  const sort: FeedSort = (SORTS as readonly string[]).includes(rawSort ?? "") ? (rawSort as FeedSort) : "popular";
  // "latest" continues by time; the ranked sorts by offset (lib/feed/pagination.ts).
  const before = sort === "latest" ? cursorTime(req.nextUrl.searchParams.get("before")) : null;
  const offset = sort === "latest" ? 0 : rankedOffset(req.nextUrl.searchParams.get("offset"));
  const page = await feedPage({ sort, before, offset, viewer: (await getSessionUser())?.id ?? null });
  // A failed page must not look like the end of the list: the browser offers a retry.
  if (!page) return NextResponse.json({ items: [], next: null }, { status: 502 });
  return NextResponse.json({ sort, ...page }, { headers: { "Cache-Control": "no-store" } });
}
