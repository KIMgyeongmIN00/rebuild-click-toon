import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { cursorTime, publicTitles, toPoseItem, toResultItem, withAuthors } from "@/lib/server/feed";
import type { SavedPoseRow } from "@/lib/server/saved-poses";
import { FEED_PAGE_SIZE, nextCursor, rankedLimit, rankedOffset, type FeedSort } from "@/lib/feed/pagination";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SORTS = ["popular", "rising", "latest"] as const;

type Row = SavedPoseRow & { kind: "pose" | "result"; result_path: string | null; uses_7d: number; likes: number };

/**
 * The home feed (H5): public results and public saved poses in one ranking
 * (인기 / 급상승 / 최신), with like counts and whether I liked each.
 */
export async function GET(req: NextRequest) {
  const rawSort = req.nextUrl.searchParams.get("sort");
  const sort: FeedSort = (SORTS as readonly string[]).includes(rawSort ?? "") ? (rawSort as FeedSort) : "popular";
  // "latest" continues by time; the ranked sorts by offset (lib/feed/pagination.ts).
  const beforeAt = sort === "latest" ? cursorTime(req.nextUrl.searchParams.get("before")) : null;
  const offset = sort === "latest" ? 0 : rankedOffset(req.nextUrl.searchParams.get("offset"));
  const sb = serverSupabase();
  const { data, error } = await sb.rpc("feed_items", { p_sort: sort, p_limit: sort === "latest" ? FEED_PAGE_SIZE : rankedLimit(offset), p_before: beforeAt });
  if (error) {
    logFailure("feed", error);
    // A failed page must not look like the end of the list: the browser offers a retry.
    return NextResponse.json({ items: [], next: null }, { status: 502 });
  }
  const fetched = data as Row[];
  const rows = fetched.slice(offset);
  const user = await getSessionUser();
  const liked = new Set<string>();
  if (user && rows.length) {
    const poseIds = rows.filter((row) => row.kind === "pose").map((row) => row.id);
    const resultIds = rows.filter((row) => row.kind === "result").map((row) => row.id);
    const [poses, results] = await Promise.all([
      poseIds.length ? sb.from("composition_likes").select("saved_pose_id").eq("user_id", user.id).in("saved_pose_id", poseIds) : null,
      resultIds.length ? sb.from("generation_likes").select("generation_id").eq("user_id", user.id).in("generation_id", resultIds) : null,
    ]);
    for (const row of poses?.data ?? []) liked.add(row.saved_pose_id);
    for (const row of results?.data ?? []) liked.add(row.generation_id);
  }
  const titles = await publicTitles(rows.filter((row) => row.kind === "result").map((row) => row.id));
  const plain = await Promise.all(rows.map((row) => {
    const counts = { uses: Number(row.uses_7d), likes: Number(row.likes), liked: liked.has(row.id), mine: user?.id === row.owner };
    return row.kind === "result"
      ? toResultItem({ id: row.id, owner: row.owner, pose: row.data, result_path: row.result_path, visibility: row.visibility, created_at: row.created_at, title: titles.get(row.id) }, counts)
      : toPoseItem(row, counts);
  }));
  // Nickname and picture of each author (QA-10); owner ids stay here.
  const items = await withAuthors(plain, rows.map((row) => row.owner));
  const next = nextCursor(sort, offset, fetched.length, rows.length ? rows[rows.length - 1].created_at : null);
  return NextResponse.json({ sort, items, next }, { headers: { "Cache-Control": "no-store" } });
}
