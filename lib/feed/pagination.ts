/**
 * Paging rules of the home feed (`/api/feed`), shared by the route and the browser.
 * "latest" pages by time (`before` = the last item's created_at). "popular" is ranked by followers,
 * so a time cursor cannot continue it: it pages by `offset`.
 */
import { GENRE_IDS, type GenreId } from "@/lib/feed/genres";

export const FEED_PAGE_SIZE = 20;
/** A ranked list ends here. */
export const FEED_RANKED_MAX = 200;
/** The same before bootstrap/0034: `feed_items` returns at most 60 rows and cannot skip any. */
export const FEED_RANKED_MAX_BEFORE_0034 = 60;

export const FEED_SORTS = ["latest", "popular"] as const;
export type FeedSort = (typeof FEED_SORTS)[number];
/** The window followers are counted in for "popular". */
export const FEED_PERIODS = ["week", "month", "all"] as const;
export type FeedPeriod = (typeof FEED_PERIODS)[number];

/** What the home shows; kept in its address. */
export type FeedView = { sort: FeedSort; period: FeedPeriod; genre: GenreId | null };
export const DEFAULT_FEED_VIEW: FeedView = { sort: "latest", period: "week", genre: null };

const oneOf = <T extends string>(list: readonly T[], value: string | null | undefined): T | null => list.find((item) => item === value) ?? null;

/** Reads the view from an address; anything unknown is the default. */
export function parseFeedView(get: (name: string) => string | null | undefined): FeedView {
  return {
    sort: oneOf(FEED_SORTS, get("sort")) ?? DEFAULT_FEED_VIEW.sort,
    period: oneOf(FEED_PERIODS, get("period")) ?? DEFAULT_FEED_VIEW.period,
    genre: oneOf(GENRE_IDS, get("genre")),
  };
}

function viewParams({ sort, period, genre }: FeedView): URLSearchParams {
  const params = new URLSearchParams();
  if (sort !== DEFAULT_FEED_VIEW.sort) params.set("sort", sort);
  if (sort === "popular" && period !== DEFAULT_FEED_VIEW.period) params.set("period", period);
  if (genre) params.set("genre", genre);
  return params;
}

/** The home's address for a view: "/" for the default. */
export function feedViewPath(view: FeedView): string {
  const query = viewParams(view).toString();
  return query ? `/?${query}` : "/";
}

/** A ranked-sort offset from the query string; anything else (negative, fractional, too large) is 0. */
export function rankedOffset(raw: string | null): number {
  if (!raw || !/^\d{1,3}$/.test(raw)) return 0;
  const value = Number(raw);
  return value < FEED_RANKED_MAX ? value : 0;
}

/**
 * The cursor of the next page, or null when there is none. `rowCount` is how many rows this page got;
 * `lastCreatedAt` is the page tail used by "latest".
 */
export function nextCursor(sort: FeedSort, offset: number, rowCount: number, lastCreatedAt: string | null, max = FEED_RANKED_MAX): string | null {
  if (rowCount < FEED_PAGE_SIZE) return null;
  if (sort === "latest") return lastCreatedAt;
  const end = offset + FEED_PAGE_SIZE;
  return end < max ? String(end) : null;
}

/** The query string for one page: `before` for "latest", `offset` for "popular". */
export function feedPageQuery(view: FeedView, cursor: string | null): string {
  const params = viewParams(view);
  if (cursor) params.set(view.sort === "latest" ? "before" : "offset", cursor);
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
