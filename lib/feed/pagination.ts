/**
 * Paging rules of the home feed (`/api/feed`), shared by the route and the browser.
 * "latest" pages by time (`before` = the last item's created_at). "popular" and "rising"
 * are ranked by a score, so a time cursor cannot continue them: they page by `offset`
 * instead, and the database function returns at most FEED_RANKED_MAX rows (`feed_items`).
 */
export const FEED_PAGE_SIZE = 24;
/** `feed_items` clamps p_limit to 60, so a ranked list ends there. */
export const FEED_RANKED_MAX = 60;

export type FeedSort = "popular" | "rising" | "latest";

/** A ranked-sort offset from the query string; anything else (negative, fractional, too large) is 0. */
export function rankedOffset(raw: string | null): number {
  if (!raw || !/^\d{1,3}$/.test(raw)) return 0;
  const value = Number(raw);
  return value < FEED_RANKED_MAX ? value : 0;
}

/** How many rows the database function must return to cover this page. */
export const rankedLimit = (offset: number): number => Math.min(offset + FEED_PAGE_SIZE, FEED_RANKED_MAX);

/**
 * The cursor of the next page, or null when there is none. `rowCount` is what the database
 * returned (before slicing a ranked page); `lastCreatedAt` is the page tail used by "latest".
 */
export function nextCursor(sort: FeedSort, offset: number, rowCount: number, lastCreatedAt: string | null): string | null {
  if (sort === "latest") return rowCount === FEED_PAGE_SIZE ? lastCreatedAt : null;
  const end = offset + FEED_PAGE_SIZE;
  return rowCount >= end && end < FEED_RANKED_MAX ? String(end) : null;
}

/** The query string for one page: `before` for "latest", `offset` for the ranked sorts. */
export function feedPageQuery(sort: FeedSort, cursor: string | null): string {
  const params = new URLSearchParams({ sort });
  if (cursor) params.set(sort === "latest" ? "before" : "offset", cursor);
  return params.toString();
}

/** Appends pages in order and drops an id seen before (ranks shift between requests). */
export function mergePages<T extends { id: string }>(pages: readonly { items: readonly T[] }[]): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const page of pages) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}
