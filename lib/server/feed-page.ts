// Server only. One page of the public feed, for /api/feed and the home's first HTML.
import { serverSupabase } from "@/lib/supabase/server";
import { publicTitles, toPoseItem, toResultItem, withAuthors } from "@/lib/server/feed";
import type { SavedPoseRow } from "@/lib/server/saved-poses";
import { FEED_PAGE_SIZE, nextCursor, rankedLimit, type FeedSort } from "@/lib/feed/pagination";
import type { FeedItem } from "@/lib/feed/types";
import { logFailure } from "@/lib/server/log";

type Row = SavedPoseRow & { kind: "pose" | "result"; result_path: string | null; uses_7d: number; likes: number };
export type FeedPageAnswer = { items: FeedItem[]; next: string | null };

/** `viewer` marks likes and own works; null reads the feed as a visitor. null when the lookup failed. */
export async function feedPage({ sort, before, offset, viewer }: { sort: FeedSort; before: string | null; offset: number; viewer: string | null }): Promise<FeedPageAnswer | null> {
  const sb = serverSupabase();
  const { data, error } = await sb.rpc("feed_items", { p_sort: sort, p_limit: sort === "latest" ? FEED_PAGE_SIZE : rankedLimit(offset), p_before: before });
  if (error) { logFailure("feed", error); return null; }
  const fetched = data as Row[];
  const rows = fetched.slice(offset);
  const liked = new Set<string>();
  if (viewer && rows.length) {
    const poseIds = rows.filter((row) => row.kind === "pose").map((row) => row.id);
    const resultIds = rows.filter((row) => row.kind === "result").map((row) => row.id);
    const [poses, results] = await Promise.all([
      poseIds.length ? sb.from("composition_likes").select("saved_pose_id").eq("user_id", viewer).in("saved_pose_id", poseIds) : null,
      resultIds.length ? sb.from("generation_likes").select("generation_id").eq("user_id", viewer).in("generation_id", resultIds) : null,
    ]);
    for (const row of poses?.data ?? []) liked.add(row.saved_pose_id);
    for (const row of results?.data ?? []) liked.add(row.generation_id);
  }
  const titles = await publicTitles(rows.filter((row) => row.kind === "result").map((row) => row.id));
  const plain = await Promise.all(rows.map((row) => {
    const counts = { uses: Number(row.uses_7d), likes: Number(row.likes), liked: liked.has(row.id), mine: viewer === row.owner };
    return row.kind === "result"
      ? toResultItem({ id: row.id, owner: row.owner, pose: row.data, result_path: row.result_path, visibility: row.visibility, created_at: row.created_at, title: titles.get(row.id) }, counts)
      : toPoseItem(row, counts);
  }));
  // Nickname and picture of each author (QA-10); owner ids stay here.
  const items = await withAuthors(plain, rows.map((row) => row.owner));
  return { items, next: nextCursor(sort, offset, fetched.length, rows.length ? rows[rows.length - 1].created_at : null) };
}
