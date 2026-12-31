"use client";

import type { FeedDetail, FeedItem, ResultFeedItem } from "@/lib/feed/types";
import type { SavedScene } from "@/lib/pose/saved-scenes";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";
import { infiniteQueryOptions, queryOptions, type QueryClient } from "@tanstack/react-query";
import type { GenreId } from "@/lib/feed/genres";
import type { CharacterWithUrls } from "@/types/character";
import { FRIENDLY, FriendlyError } from "@/lib/ui/friendly-error";
import { browserSupabase } from "@/lib/supabase/browser";
import type { DrawingStyles } from "@/lib/drawing-styles";
import type { CreditStatus } from "@/lib/quota";
import { DEFAULT_POLICY, type ServicePolicy } from "@/lib/service-policy";
import { feedPageQuery, feedViewPath, type FeedView } from "@/lib/feed/pagination";

/**
 * Shared page data. Each key is fetched once and reused across pages until
 * it goes stale or a change invalidates it (see invalidate* below), instead
 * of every page fetching on every visit.
 */
export const queryKeys = {
  session: ["session"] as const,
  characters: ["characters"] as const,
  drawingStyles: ["drawing-styles"] as const,
  quota: ["quota"] as const,
  gallery: ["generations", "list"] as const,
  hourlyUsage: ["hourly-usage"] as const,
  policy: ["service-policy"] as const,
  generation: (id: string) => ["generations", "item", id] as const,
  /** My rating of a pose result; the workshop result view and 내 작품 share it. */
  generationFeedback: (id: string) => ["generations", "feedback", id] as const,
  feedbackOffer: (id: string) => ["feedback-offer", id] as const,
  wallet: ["wallet"] as const,
  ledger: ["wallet", "ledger"] as const,
  payments: ["payments", "history"] as const,
  paymentStatus: ["payments", "status"] as const,
  usage: ["usage", "history"] as const,
  savedPoses: ["saved-poses"] as const,
  popular: (window: string, kind = "pose") => ["compositions", "popular", window, kind] as const,
  feed: (view: FeedView) => ["feed", feedViewPath(view)] as const,
  feedDetail: (id: string) => ["feed", "item", id] as const,
  compositionCounts: (keys: string) => ["compositions", "counts", keys] as const,
};

async function json<T>(url: string, onError: (status: number) => Error): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw onError(response.status);
  return body as T;
}

/** The signed-in user, or null. Login and logout reset the whole cache (QueryProvider). */
export const sessionQuery = queryOptions({
  queryKey: queryKeys.session,
  queryFn: async () => {
    const { data } = await browserSupabase().auth.getUser();
    return data.user ? { id: data.user.id, email: data.user.email ?? null } : null;
  },
  staleTime: 5 * 60_000,
});

export const charactersQuery = queryOptions({
  queryKey: queryKeys.characters,
  queryFn: async () => (await json<{ items: CharacterWithUrls[] }>("/api/characters", (status) =>
    new FriendlyError(status === 401 ? FRIENDLY.login : FRIENDLY.charactersLoad))).items,
});

/** 내 그림체. `available` is false until bootstrap/0036 is applied. */
export const drawingStylesQuery = queryOptions({
  queryKey: queryKeys.drawingStyles,
  queryFn: () => json<DrawingStyles>("/api/drawing-styles", (status) => new FriendlyError(status === 401 ? FRIENDLY.login : FRIENDLY.drawingStylesLoad)),
});

export type PaymentStatus = { signedIn: boolean; enabled: boolean; active: { name: string; until: string } | null };
/** Whether this viewer may pay and which pass is active; drives the plan buttons on /pricing. */
export const paymentStatusQuery = queryOptions({
  queryKey: queryKeys.paymentStatus,
  queryFn: () => json<PaymentStatus>("/api/payments/payapp/status", () => new FriendlyError(FRIENDLY.paymentStart)),
});

export type Quota = CreditStatus;
/** Signed-out visitors get null instead of an error. */
export const quotaQuery = queryOptions({
  queryKey: queryKeys.quota,
  queryFn: async (): Promise<Quota | null> => {
    const response = await fetch("/api/quota", { cache: "no-store" });
    return response.ok ? response.json() : null;
  },
});

/**
 * `thumb_url` is the small list picture (null until the browser has made one); `result_url` the original.
 * `title` is absent while the database has no title column (bootstrap/0018); null means untitled.
 */
export type GalleryItem = { id: string; character_id: string; character_name: string; provider: string; model: string; created_at: string; result_url: string | null; thumb_url: string | null; visibility?: "private" | "composition" | "with_image"; extra_prompt?: string | null; title?: string | null; /** Absent until bootstrap/0034 is applied. */ genre?: GenreId | null };
export type GalleryPage = { items: GalleryItem[]; nextBefore: string | null };
/** Pages of my finished results, newest first (24 a page). */
export const galleryQuery = infiniteQueryOptions({
  queryKey: queryKeys.gallery,
  queryFn: async ({ pageParam }: { pageParam: string | null }) => json<GalleryPage>(
    `/api/generations${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ""}`,
    (status) => new FriendlyError(status === 401 ? FRIENDLY.galleryLogin : FRIENDLY.galleryLoad)),
  initialPageParam: null as string | null,
  getNextPageParam: (last) => last.nextBefore,
});

/** `limit` is absent until bootstrap/0031 is applied. */
type HourlyCount = { used: number; nextAt: string | null; limit?: number };
export type HourlyUsage = { exempt: boolean; generation: HourlyCount; reference: HourlyCount;
  /** Registrations in the current 24-hour window; `nextAt` is when the whole count starts over. */
  character?: HourlyCount };
export const hourlyUsageQuery = queryOptions({
  queryKey: queryKeys.hourlyUsage,
  queryFn: async (): Promise<HourlyUsage | null> => {
    const response = await fetch("/api/hourly-usage", { cache: "no-store" });
    return response.ok ? response.json() : null;
  },
  refetchInterval: 30_000,
});

/** Free-plan rules for signed-out screens. Members get their own numbers from `quotaQuery`. */
export const policyQuery = queryOptions({
  queryKey: queryKeys.policy,
  queryFn: () => json<ServicePolicy>("/api/policy", () => new FriendlyError(FRIENDLY.busy)),
  placeholderData: DEFAULT_POLICY,
  staleTime: 5 * 60_000,
});

export type LedgerEntry = { id: string; delta: number; reason: "topup" | "generation" | "refund" | "adjust" | "free_refill" | "expire" | "revoke"; bucket?: "free" | "paid"; ref: string | null; created_at: string };
/** Pages of the credit ledger; pass the previous page's nextBefore to go back further. */
export const ledgerQuery = {
  queryKey: queryKeys.ledger,
  queryFn: async ({ pageParam }: { pageParam: string | null }) => json<{ items: LedgerEntry[]; nextBefore: string | null }>(
    `/api/wallet/ledger${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ""}`, () => new FriendlyError(FRIENDLY.busy)),
  initialPageParam: null as string | null,
  getNextPageParam: (last: { nextBefore: string | null }) => last.nextBefore,
};

export type PaymentOrder = { order_id: string; pack_id: string; amount: number; credits: number; status: "pending" | "paid" | "failed" | "canceled"; method: string | null; approved_at: string | null; fail_message: string | null; created_at: string };
export const paymentsQuery = queryOptions({
  queryKey: queryKeys.payments,
  queryFn: async () => (await json<{ items: PaymentOrder[] }>("/api/payments/history", () => new FriendlyError(FRIENDLY.busy))).items,
});

export type UsageItem = import("@/app/api/usage/history/route").UsageItem;
/** Pages of usage history (generations and photo analyses), newest first. */
export const usageHistoryQuery = {
  queryKey: queryKeys.usage,
  queryFn: async ({ pageParam }: { pageParam: string | null }) => json<{ items: UsageItem[]; nextBefore: string | null }>(
    `/api/usage/history${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ""}`, () => new FriendlyError(FRIENDLY.busy)),
  initialPageParam: null as string | null,
  getNextPageParam: (last: { nextBefore: string | null }) => last.nextBefore,
};

/** After a generation is requested or finishes: counts, credits and the gallery move. */
export function invalidateAfterGeneration(client: QueryClient) {
  void client.invalidateQueries({ queryKey: queryKeys.quota });
  void client.invalidateQueries({ queryKey: queryKeys.hourlyUsage });
  void client.invalidateQueries({ queryKey: queryKeys.gallery });
  void client.invalidateQueries({ queryKey: queryKeys.wallet });
  void client.invalidateQueries({ queryKey: queryKeys.usage });
}

/** After a result title changes: the feed, its detail windows, the popular chart and creator profiles. */
export function invalidatePublicTitles(client: QueryClient) {
  void client.invalidateQueries({ queryKey: ["feed"] });
  void client.invalidateQueries({ queryKey: ["compositions", "popular"] });
  void client.invalidateQueries({ queryKey: ["creators"] });
}

/** After a character is created, changed, shared, saved from another member or deleted. */
export function invalidateCharacters(client: QueryClient) {
  void client.invalidateQueries({ queryKey: queryKeys.characters });
}

export type AccountSavedPose = SavedScene & { resultUrl?: string | null; description?: string | null };
export type PoseCollection = { id: string; name: string };
/** My saved poses and collections (W14, W16). */
export const savedPosesQuery = queryOptions({
  queryKey: queryKeys.savedPoses,
  queryFn: () => json<{ items: AccountSavedPose[]; collections: PoseCollection[] }>("/api/saved-poses", (status) =>
    new FriendlyError(status === 401 ? FRIENDLY.login : "저장한 자세를 불러오지 못했어요.")),
});

export type PopularEntry = {
  key: string; rank: number; previousRank: number | null;
  /** Likes given in the window (popular_by_likes, bootstrap/0011). */
  likes: number;
  /** Present for kind "result": the public result's picture, figures and settings. */
  result?: Pick<ResultFeedItem, "id" | "image" | "figures" | "settings" | "title">;
  /** Present for a public saved pose (saved:<id>): its name, thumbnail and silhouette figures. */
  saved?: { id: string; name: string; image: string | null; figures: SilhouetteFigure[] };
};
/** [현재 미사용 · 추후 사용] components/home/popular-poses.tsx만 쓰며, 2026-12-26부터 화면에 없다. */
export const popularQuery = (window: "realtime" | "today" | "week", kind: "pose" | "result" = "pose") => queryOptions({
  queryKey: queryKeys.popular(window, kind),
  queryFn: async () => (await json<{ items: PopularEntry[] }>(`/api/compositions/popular?window=${window}&kind=${kind}`, () => new Error("popular"))).items,
  refetchInterval: 60_000,
});

export type { FeedItem, FeedDetail } from "@/lib/feed/types";
/** `filters`: periods and genres work (bootstrap/0034 is applied). */
export type FeedPage = { items: FeedItem[]; next: string | null; filters: boolean };
/** The home feed, FEED_PAGE_SIZE items per page; `next` is the server's cursor (lib/feed/pagination.ts). */
export const feedQuery = (view: FeedView) => infiniteQueryOptions({
  queryKey: queryKeys.feed(view),
  initialPageParam: null as string | null,
  queryFn: async ({ pageParam }): Promise<FeedPage> => {
    const body = await json<FeedPage>(`/api/feed?${feedPageQuery(view, pageParam)}`, () => new Error("feed"));
    return { items: body.items, next: body.next ?? null, filters: body.filters === true };
  },
  getNextPageParam: (last) => last.next,
});
/** One public result or pose for the detail window; a 404 means it is private now. */
export const feedDetailQuery = (id: string) => queryOptions({
  queryKey: queryKeys.feedDetail(id),
  queryFn: async (): Promise<FeedDetail | null> => {
    const response = await fetch(`/api/feed/${encodeURIComponent(id)}`, { cache: "no-store" });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("feed detail");
    return (await response.json()).item as FeedDetail;
  },
  enabled: /^[0-9a-f-]{36}$/i.test(id),
});

/** 7-day use counts for the given composition keys. */
export const compositionCountsQuery = (keys: string[]) => queryOptions({
  queryKey: queryKeys.compositionCounts([...keys].sort().join(",")),
  queryFn: async () => (await json<{ counts: Record<string, number> }>(`/api/compositions/counts?keys=${encodeURIComponent([...keys].sort().join(","))}`, () => new Error("counts"))).counts,
  enabled: keys.length > 0,
  refetchInterval: 60_000,
});
