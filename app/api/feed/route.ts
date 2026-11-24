import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { toEntry, withoutCharacters, type SavedPoseRow } from "@/lib/server/saved-poses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SORTS = ["popular", "rising", "latest"] as const;
const PAGE = 24;

/** Public saved poses (H5): 인기 / 급상승 / 최신, with like counts and whether I liked each. */
export async function GET(req: NextRequest) {
  const rawSort = req.nextUrl.searchParams.get("sort");
  const sort = (SORTS as readonly string[]).includes(rawSort ?? "") ? rawSort! : "popular";
  const before = req.nextUrl.searchParams.get("before");
  const beforeAt = before && !Number.isNaN(Date.parse(before)) ? before : null;
  const sb = serverSupabase();
  const { data, error } = await sb.rpc("feed_saved_poses", { p_sort: sort, p_limit: PAGE, p_before: beforeAt });
  if (error) {
    console.error("[feed]", error.message);
    return NextResponse.json({ items: [], next: null });
  }
  const rows = data as (SavedPoseRow & { uses_7d: number; likes: number })[];
  const user = await getSessionUser();
  const liked = new Set<string>();
  if (user && rows.length) {
    const { data: mine } = await sb.from("composition_likes").select("saved_pose_id").eq("user_id", user.id).in("saved_pose_id", rows.map((row) => row.id));
    for (const row of mine ?? []) liked.add(row.saved_pose_id);
  }
  const items = await Promise.all(rows.map(async (row) => {
    const entry = withoutCharacters(await toEntry({ ...row, collection_id: null }));
    return { ...entry, collectionId: null, uses: Number(row.uses_7d), likes: Number(row.likes), liked: liked.has(row.id), mine: user?.id === row.owner };
  }));
  // Only "latest" pages by time; the ranked sorts show one page.
  const next = sort === "latest" && rows.length === PAGE ? rows[rows.length - 1].created_at : null;
  return NextResponse.json({ sort, items, next }, { headers: { "Cache-Control": "no-store" } });
}
