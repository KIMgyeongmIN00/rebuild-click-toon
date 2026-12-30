// Server only. One page of the public feed, for /api/feed and the home's first HTML.
import { serverSupabase } from "@/lib/supabase/server";
import { publicTitles, toPoseItem, toResultItem, withAuthors } from "@/lib/server/feed";
import type { SavedPoseRow } from "@/lib/server/saved-poses";
import { FEED_PAGE_SIZE, FEED_RANKED_MAX, FEED_RANKED_MAX_BEFORE_0034, nextCursor, type FeedView } from "@/lib/feed/pagination";
import { isMissingFeedbackSchema as isMissingFunction } from "@/lib/server/result-feedback";
import type { FeedItem } from "@/lib/feed/types";
import { logFailure } from "@/lib/server/log";

type Row = SavedPoseRow & { kind: "pose" | "result"; result_path: string | null; uses_7d: number; likes: number };
/** `filters`: periods and genres work (bootstrap/0034 is applied). */
export type FeedPageAnswer = { items: FeedItem[]; next: string | null; filters: boolean };
type Page = { view: FeedView; before: string | null; offset: number };
type Fetched = { rows: Row[]; filters: boolean };

/** After 0034 was found missing, the older function is asked first for a minute. */
let olderUntil = 0;

/** One page of rows, or null when the lookup failed. */
async function fetchRows({ view, before, offset }: Page): Promise<Fetched | null> {
  const sb = serverSupabase();
  if (olderUntil < Date.now()) {
    const { data, error } = await sb.rpc("feed_items_v2", {
      p_sort: view.sort, p_period: view.period, p_genre: view.genre, p_limit: FEED_PAGE_SIZE, p_offset: view.sort === "popular" ? offset : 0, p_before: before,
    });
    if (!error) return { rows: data as Row[], filters: true };
    if (!isMissingFunction(error)) { logFailure("feed", error); return null; }
    olderUntil = Date.now() + 60_000;
  }
  const limit = view.sort === "latest" ? FEED_PAGE_SIZE : Math.min(offset + FEED_PAGE_SIZE, FEED_RANKED_MAX_BEFORE_0034);
  const { data, error } = await sb.rpc("feed_items", { p_sort: view.sort, p_limit: limit, p_before: before });
  if (error) { logFailure("feed", error); return null; }
  return { rows: (data as Row[]).slice(offset), filters: false };
}

/** `viewer` marks likes and own works; null reads the feed as a visitor. null when the lookup failed. */
export async function feedPage({ viewer, ...page }: Page & { viewer: string | null }): Promise<FeedPageAnswer | null> {
  const sb = serverSupabase();
  const fetched = await fetchRows(page);
  if (!fetched) return null;
  const { rows, filters } = fetched;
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
  return { items, next: nextCursor(page.view.sort, page.offset, rows.length, rows.at(-1)?.created_at ?? null, filters ? FEED_RANKED_MAX : FEED_RANKED_MAX_BEFORE_0034), filters };
}
