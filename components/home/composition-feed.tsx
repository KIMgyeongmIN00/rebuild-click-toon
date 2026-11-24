"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Heart } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PoseSilhouette } from "@/components/pose-editor/workshop/pose-silhouette";
import { ULTIMATE_DUO_PRESETS } from "@/components/pose-editor/ultimate-duo-presets";
import { compositionHref, FEATURED_DUO_IDS } from "@/lib/pose/home-compositions";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";
import { feedQuery, queryKeys, sessionQuery, type FeedEntry } from "@/lib/data/queries";
import { useHydrated } from "@/lib/ui/use-hydrated";

const SORTS = [{ id: "popular", label: "인기" }, { id: "rising", label: "급상승" }, { id: "latest", label: "최신" }] as const;
type Sort = (typeof SORTS)[number]["id"];

const FEATURED = FEATURED_DUO_IDS.flatMap((id) => {
  const preset = ULTIMATE_DUO_PRESETS.find((item) => item.id === id);
  return preset ? [{ id, label: preset.label, hint: preset.hint, group: preset.group, figures: [preset.left, preset.right] as SilhouetteFigure[] }] : [];
});

function figuresOf(entry: FeedEntry): SilhouetteFigure[] {
  if (entry.scope === "figure") return [{ pose: entry.pose }];
  if (entry.scope === "scene") return entry.figures.flatMap((figure) => figure.ultimateRigPose ? [{ pose: figure.ultimateRigPose, position: figure.position, rotationY: figure.rotationY }] : []);
  return [];
}

const matches = (words: string[], texts: string[]) => !words.length || words.some((word) => texts.some((text) => text.toLowerCase().includes(word)));

/**
 * 구도 둘러보기 (H5): public saved poses by 인기 (7-day uses x 3 + likes),
 * 급상승 (24-hour uses) or 최신, with likes; the editorial 2-person
 * compositions follow so the feed is never empty. The home search box
 * narrows both.
 */
export function CompositionFeed({ query }: { query: string }) {
  const [sort, setSort] = useState<Sort>("popular");
  const hydrated = useHydrated();
  const client = useQueryClient();
  const signedIn = !!useQuery(sessionQuery).data;
  const shared = useQuery(feedQuery(sort)).data;
  const words = query.trim().toLowerCase().split(/\s+/).filter((word) => word.length > 1);
  const publicItems = (hydrated ? shared ?? [] : []).filter((item) => matches(words, [item.name, ...item.tags]));
  const featured = FEATURED.filter((item) => matches(words, [item.label, item.hint, item.group]));
  const editorial = publicItems.length || featured.length ? featured : FEATURED;

  async function toggleLike(item: FeedEntry) {
    if (!signedIn) { toast.info("로그인하면 좋아요를 남길 수 있어요."); return; }
    const key = queryKeys.feed(sort);
    const flip = (liked: boolean) => client.setQueryData<FeedEntry[]>(key, (items) => items?.map((entry) => entry.id === item.id ? { ...entry, liked, likes: entry.likes + (liked ? 1 : -1) } : entry));
    flip(!item.liked);
    const response = await fetch(`/api/saved-poses/${item.id}/like`, { method: item.liked ? "DELETE" : "POST" }).catch(() => null);
    if (!response?.ok) { flip(item.liked); toast.error("좋아요를 반영하지 못했어요."); }
  }

  return (
    <section aria-labelledby="feed-title" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="feed-title" className="text-lg font-semibold">구도 둘러보기</h2>
          <p className="text-xs text-[var(--muted)]">다른 사람이 공개한 구도와 기본 2인 구도예요. 자세 저장에서 공개하면 여기에 올라와요.</p>
        </div>
        <div role="tablist" aria-label="피드 정렬" className="flex gap-1 rounded-full bg-[var(--surface-2)] p-0.5">
          {SORTS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={sort === item.id} onClick={() => setSort(item.id)}
              className={`rounded-full px-3 py-1 text-xs transition ${sort === item.id ? "bg-[var(--surface)] font-medium shadow-sm" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}>{item.label}</button>
          ))}
        </div>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {publicItems.map((item) => {
          const figures = figuresOf(item);
          const picture = item.resultUrl ?? item.thumbUrl;
          return (
            <li key={item.id} className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
              <div className="relative flex aspect-[4/3] items-center justify-center bg-[var(--surface-2)]">
                {picture
                  // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                  ? <img src={picture} alt="" className="h-full w-full object-cover" />
                  : figures.length ? <PoseSilhouette figures={figures} className="h-4/5 w-4/5 text-[#4c7df0]" /> : null}
                {item.visibility === "with_image" && <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] text-white">결과 그림</span>}
              </div>
              <div className="flex flex-1 flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{item.name}</p>
                    <p className="truncate text-xs text-[var(--muted)]">{item.tags.length ? item.tags.map((tag) => `#${tag}`).join(" ") : `최근 7일 ${item.uses}번 사용`}</p>
                  </div>
                  <button type="button" onClick={() => void toggleLike(item)} disabled={item.mine} aria-pressed={item.liked} aria-label={`좋아요 ${item.likes}개`}
                    className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs transition disabled:opacity-60 ${item.liked ? "text-[#d9485f]" : "text-[var(--muted)] hover:text-[#d9485f]"}`}>
                    <Heart size={14} fill={item.liked ? "currentColor" : "none"} aria-hidden="true" /> {item.likes}
                  </button>
                </div>
                <Link href={`/workshop?saved=${item.id}`} className="mt-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90">
                  이 구도로 만들기 <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>
            </li>
          );
        })}
        {editorial.map((item) => (
          <li key={item.id} className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            <div className="relative flex aspect-[4/3] items-center justify-center bg-[var(--surface-2)]">
              <PoseSilhouette figures={item.figures} className="h-4/5 w-4/5 text-[#4c7df0]" />
              <span className="absolute left-2 top-2 rounded-full bg-[var(--surface)] px-2 py-0.5 text-[10px] text-[var(--muted)]">기본 구도</span>
            </div>
            <div className="flex flex-1 flex-col gap-2 p-4">
              <div>
                <p className="text-sm font-semibold">{item.label}</p>
                <p className="text-xs text-[var(--muted)]">{item.hint}</p>
              </div>
              <Link href={compositionHref({ duo: item.id })} className="mt-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90">
                이 구도로 만들기 <ArrowRight size={13} aria-hidden="true" />
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
