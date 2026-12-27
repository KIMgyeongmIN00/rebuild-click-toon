// Server only. The first feed page inside the home's HTML, read on every visit (app/(app)/page.tsx).
import { compositionCounts } from "@/lib/server/composition-counts";
import { feedPage, type FeedPageAnswer } from "@/lib/server/feed-page";
import { getSessionUser } from "@/lib/supabase/session";
import { EXAMPLE_PICTURES } from "@/lib/home/example-feed";
import { logFailure } from "@/lib/server/log";

/**
 * The first 인기 page with this visitor's likes, and the examples' use counts (they decide the examples'
 * order). `at` is when it was read: the browser takes a newer answer once and keeps its own list otherwise.
 */
export type HomeFeed = FeedPageAnswer & { counts: Record<string, number>; at: number };

/** A slow database must not hold the feed: after this the browser loads it itself, with a retry button. */
const HOME_WAIT_MS = 3_000;

async function read(): Promise<HomeFeed | null> {
  const [page, counts] = await Promise.all([
    getSessionUser().then((user) => feedPage({ sort: "popular", before: null, offset: 0, viewer: user?.id ?? null })),
    compositionCounts([...new Set(EXAMPLE_PICTURES.map((picture) => picture.key))]),
  ]);
  return page && { ...page, counts, at: Date.now() };
}

/** Holds likes and ownership of the signed-in visitor: never cache it across requests. null: error or too slow. */
export async function homeFeed(): Promise<HomeFeed | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read(),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), HOME_WAIT_MS); }),
    ]);
  } catch (error) {
    logFailure("home feed", error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
