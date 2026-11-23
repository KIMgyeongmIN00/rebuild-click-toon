"use client";

import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { CharacterWithUrls } from "@/types/character";
import { FRIENDLY, FriendlyError } from "@/lib/ui/friendly-error";
import { browserSupabase } from "@/lib/supabase/browser";

/**
 * Shared page data. Each key is fetched once and reused across pages until
 * it goes stale or a change invalidates it (see invalidate* below), instead
 * of every page fetching on every visit.
 */
export const queryKeys = {
  session: ["session"] as const,
  characters: ["characters"] as const,
  quota: ["quota"] as const,
  gallery: ["generations", "list"] as const,
  hourlyUsage: ["hourly-usage"] as const,
  generation: (id: string) => ["generations", "item", id] as const,
  wallet: ["wallet"] as const,
  ledger: ["wallet", "ledger"] as const,
  payments: ["payments", "history"] as const,
  usage: ["usage", "history"] as const,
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

export type Quota = { unlimited?: boolean; paidLeft?: number; pose: { left: number }; concept: { left: number } };
/** Signed-out visitors get null instead of an error. */
export const quotaQuery = queryOptions({
  queryKey: queryKeys.quota,
  queryFn: async (): Promise<Quota | null> => {
    const response = await fetch("/api/quota", { cache: "no-store" });
    return response.ok ? response.json() : null;
  },
});

export type GalleryItem = { id: string; character_id: string; character_name: string; provider: string; model: string; created_at: string; result_url: string };
export const galleryQuery = queryOptions({
  queryKey: queryKeys.gallery,
  queryFn: async () => (await json<{ items: GalleryItem[] }>("/api/generations", (status) =>
    new FriendlyError(status === 401 ? FRIENDLY.galleryLogin : FRIENDLY.galleryLoad))).items,
});

export type HourlyUsage = { exempt: boolean; generation: { used: number; nextAt: string | null }; reference: { used: number; nextAt: string | null } };
export const hourlyUsageQuery = queryOptions({
  queryKey: queryKeys.hourlyUsage,
  queryFn: async (): Promise<HourlyUsage | null> => {
    const response = await fetch("/api/hourly-usage", { cache: "no-store" });
    return response.ok ? response.json() : null;
  },
  refetchInterval: 30_000,
});

export const walletQuery = queryOptions({
  queryKey: queryKeys.wallet,
  queryFn: async () => (await json<{ balance: number }>("/api/wallet", () => new FriendlyError(FRIENDLY.busy))).balance ?? 0,
});

export type LedgerEntry = { id: string; delta: number; reason: "topup" | "generation" | "refund" | "adjust"; ref: string | null; created_at: string };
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

/** After a character is created, changed or deleted. */
export function invalidateCharacters(client: QueryClient) {
  void client.invalidateQueries({ queryKey: queryKeys.characters });
}
