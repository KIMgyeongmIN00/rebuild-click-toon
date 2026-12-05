"use client";

import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { CreatorPage, MyProfile } from "./creator";

export const creatorKeys = {
  me: ["profile", "me"] as const,
  works: (publicId: string) => ["creators", publicId, "works"] as const,
};

/** My public profile (마이페이지 > 프로필). */
export const myProfileQuery = queryOptions({
  queryKey: creatorKeys.me,
  queryFn: async (): Promise<MyProfile> => {
    const response = await fetch("/api/profile", { cache: "no-store" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error ?? "프로필을 불러오지 못했어요.");
    return body as MyProfile;
  },
});

/** A creator's public works, 24 at a time, newest first. */
export const creatorWorksQuery = (publicId: string) => infiniteQueryOptions({
  queryKey: creatorKeys.works(publicId),
  initialPageParam: null as string | null,
  queryFn: async ({ pageParam }): Promise<CreatorPage> => {
    const query = pageParam ? `?before=${encodeURIComponent(pageParam)}` : "";
    const response = await fetch(`/api/creators/${encodeURIComponent(publicId)}${query}`, { cache: "no-store" });
    if (!response.ok) throw new Error("creator works");
    return response.json();
  },
  getNextPageParam: (last) => last.next,
});
