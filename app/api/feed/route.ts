import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { cursorTime } from "@/lib/server/feed";
import { feedPage } from "@/lib/server/feed-page";
import { parseFeedView, rankedOffset } from "@/lib/feed/pagination";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The home feed (H5): public results and public saved poses, newest first or by followers in a
 * period (`sort`, `period`), in one genre or all, with like counts and whether I liked each.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const view = parseFeedView((name) => params.get(name));
  // "latest" continues by time; "popular" by offset (lib/feed/pagination.ts).
  const before = view.sort === "latest" ? cursorTime(params.get("before")) : null;
  const offset = view.sort === "latest" ? 0 : rankedOffset(params.get("offset"));
  const page = await feedPage({ view, before, offset, viewer: (await getSessionUser())?.id ?? null });
  // A failed page must not look like the end of the list: the browser offers a retry.
  if (!page) return NextResponse.json({ items: [], next: null }, { status: 502 });
  return NextResponse.json({ sort: view.sort, ...page }, { headers: { "Cache-Control": "no-store" } });
}
