"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Heart, Repeat2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PoseSilhouette } from "@/components/pose-editor/workshop/pose-silhouette";
import { PAINT_STYLES } from "@/lib/pose/paint-styles";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";
import { EXAMPLE_PICTURES, exampleImage, picturesFor, SITUATIONS } from "@/lib/home/example-feed";
import { compositionCountsQuery, feedQuery, queryKeys, sessionQuery, type FeedEntry } from "@/lib/data/queries";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { compositionInfo } from "./composition-info";

const SORTS = [{ id: "popular", label: "인기" }, { id: "rising", label: "급상승" }, { id: "latest", label: "최신" }] as const;
type Sort = (typeof SORTS)[number]["id"];
const FILTERS = ["전체", ...SITUATIONS, "2인"] as const;
type Filter = (typeof FILTERS)[number];

type Item = {
  id: string;
  title: string;
  image: string | null;
  ratio?: number;
  figures: SilhouetteFigure[];
  href: string;
  useKey: string;
  composition: string;
  tags: string[];
  byline: string;
  example: boolean;
  shared?: FeedEntry;
  variants: { id: string; image: string; title: string }[];
};

function figuresOf(entry: FeedEntry): SilhouetteFigure[] {
  if (entry.scope === "figure") return [{ pose: entry.pose }];
  if (entry.scope === "scene") return entry.figures.flatMap((figure) => figure.ultimateRigPose ? [{ pose: figure.ultimateRigPose, position: figure.position, rotationY: figure.rotationY }] : []);
  return [];
}

const EXAMPLE_ITEMS: Item[] = EXAMPLE_PICTURES.flatMap((picture) => {
  const info = compositionInfo(picture.key);
  if (!info) return [];
  return [{
    id: `example-${picture.id}`, title: picture.title, image: exampleImage(picture), ratio: picture.ratio, figures: info.figures, href: info.href,
    useKey: picture.key, composition: info.label, tags: picture.tags, byline: `${picture.cast.join(" · ")} · ${PAINT_STYLES[picture.style].label}`, example: true,
    variants: picturesFor(picture.key).filter((other) => other.id !== picture.id).map((other) => ({ id: other.id, image: exampleImage(other), title: other.title })),
  }];
});

function sharedItem(entry: FeedEntry): Item {
  return {
    id: entry.id, title: entry.name, image: entry.resultUrl ?? entry.thumbUrl ?? null, figures: figuresOf(entry), href: `/workshop?saved=${entry.id}`,
    useKey: `saved:${entry.id}`, composition: entry.visibility === "with_image" ? "결과 그림 공개" : "구도 공개", tags: entry.tags,
    byline: entry.mine ? "내 작품" : "클릭툰 작가", example: false, shared: entry, variants: [],
  };
}

const matches = (words: string[], texts: string[]) => !words.length || words.some((word) => texts.some((text) => text.toLowerCase().includes(word)));

/**
 * 다른 사람들의 결과물 (H5): a masonry feed of pictures. Public saves come
 * first (인기 = 7-day uses x 3 + likes, 급상승 = 24-hour uses, 최신), then
 * operator examples ordered by real use, so the feed is never empty.
 * Situation chips and the home search box narrow it; hovering a picture
 * shows its 3D composition and "이 구도로 만들기".
 */
export function CompositionFeed({ query }: { query: string }) {
  const [sort, setSort] = useState<Sort>("popular");
  const [filter, setFilter] = useState<Filter>("전체");
  const hydrated = useHydrated();
  const client = useQueryClient();
  const signedIn = !!useQuery(sessionQuery).data;
  const shared = useQuery(feedQuery(sort)).data;
  const sharedItems = (hydrated ? shared ?? [] : []).map(sharedItem);
  const keys = [...new Set([...EXAMPLE_ITEMS, ...sharedItems].map((item) => item.useKey))];
  const counts = useQuery(compositionCountsQuery(keys)).data ?? {};

  const examples = sort === "latest" ? EXAMPLE_ITEMS
    : [...EXAMPLE_ITEMS].sort((a, b) => (counts[b.useKey] ?? 0) - (counts[a.useKey] ?? 0));
  const words = query.trim().toLowerCase().split(/\s+/).filter((word) => word.length > 1);
  const visible = [...sharedItems, ...examples].filter((item) =>
    (filter === "전체" || (filter === "2인" ? item.figures.length >= 2 : item.tags.includes(filter)))
    && matches(words, [item.title, item.composition, ...item.tags]));

  async function toggleLike(entry: FeedEntry) {
    if (!signedIn) { toast.info("로그인하면 좋아요를 남길 수 있어요."); return; }
    const key = queryKeys.feed(sort);
    const flip = (liked: boolean) => client.setQueryData<FeedEntry[]>(key, (items) => items?.map((item) => item.id === entry.id ? { ...item, liked, likes: item.likes + (liked ? 1 : -1) } : item));
    flip(!entry.liked);
    const response = await fetch(`/api/saved-poses/${entry.id}/like`, { method: entry.liked ? "DELETE" : "POST" }).catch(() => null);
    if (!response?.ok) { flip(entry.liked); toast.error("좋아요를 반영하지 못했어요."); }
  }

  return (
    <section aria-labelledby="feed-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="feed-title" className="text-lg font-semibold">다른 사람들의 결과물</h2>
          <div role="tablist" aria-label="피드 정렬" className="flex gap-1">
            {SORTS.map((item) => (
              <button key={item.id} type="button" role="tab" aria-selected={sort === item.id} onClick={() => setSort(item.id)}
                className={`rounded-full px-3 py-1 text-xs transition ${sort === item.id ? "bg-[var(--foreground)] font-medium text-[var(--background)]" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}>{item.label}</button>
            ))}
          </div>
        </div>
        <div role="group" aria-label="상황" className="flex flex-wrap gap-1">
          {FILTERS.map((item) => (
            <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}
              className={`rounded-full px-2.5 py-1 text-[11px] transition ${filter === item ? "bg-[var(--accent)]/15 font-medium text-[var(--accent)]" : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--foreground)]"}`}>{item}</button>
          ))}
        </div>
      </div>
      {visible.length === 0 ? (
        <p className="rounded-2xl bg-[var(--surface)] p-6 text-center text-sm text-[var(--muted)]">찾는 결과물이 없어요. 다른 상황을 골라 보거나 작업실에서 직접 만들어 보세요.</p>
      ) : (
        <ul className="columns-2 gap-3 md:columns-3 lg:columns-4">
          {visible.map((item) => (
            <li key={item.id} className="mb-3 break-inside-avoid overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
              <div className="group relative bg-[var(--surface-2)]" style={item.ratio ? { aspectRatio: String(item.ratio) } : undefined}>
                {item.image
                  // eslint-disable-next-line @next/next/no-img-element -- static example or signed storage URL
                  ? <img src={item.image} alt={item.title} loading="lazy" className={item.ratio ? "absolute inset-0 h-full w-full object-cover" : "block w-full"} />
                  : <div className="flex aspect-[4/3] items-center justify-center"><PoseSilhouette figures={item.figures} className="h-4/5 w-4/5 text-[#4c7df0]" /></div>}
                {item.example && <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] text-white">운영 예시</span>}
                {item.figures.length > 0 && (
                  <Link href={item.href} aria-label={`${item.title} 구도로 만들기`}
                    className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#1f1b24]/70 text-[#e9e4f0] opacity-0 transition focus-visible:opacity-100 group-hover:opacity-100">
                    <span className="flex h-20 w-16 items-center justify-center rounded-lg border border-white/30 p-1" title="3D 구도"><PoseSilhouette figures={item.figures} className="h-full w-full" /></span>
                    <span className="flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)]">이 구도로 만들기 <ArrowRight size={12} aria-hidden="true" /></span>
                  </Link>
                )}
              </div>
              <div className="space-y-1.5 p-3">
                <p className="truncate text-sm font-semibold">{item.title}</p>
                <p className="flex items-center gap-1.5 truncate text-[11px] text-[var(--muted)]">
                  <span className="h-4 w-4 shrink-0 rounded-full bg-[var(--surface-2)]" aria-hidden="true" />{item.byline} · {item.composition}
                </p>
                <div className="flex items-center gap-3 text-[11px]">
                  {item.shared && (
                    <button type="button" onClick={() => void toggleLike(item.shared!)} disabled={item.shared.mine} aria-pressed={item.shared.liked} aria-label={`좋아요 ${item.shared.likes}개`}
                      className={`flex items-center gap-0.5 transition disabled:opacity-60 ${item.shared.liked ? "text-[#d9485f]" : "text-[var(--muted)] hover:text-[#d9485f]"}`}>
                      <Heart size={12} fill={item.shared.liked ? "currentColor" : "none"} aria-hidden="true" /> {item.shared.likes}
                    </button>
                  )}
                  <Link href={item.href} className="flex items-center gap-0.5 text-[var(--accent)] hover:underline"><Repeat2 size={12} aria-hidden="true" /> 이 구도로 {counts[item.useKey] ?? 0}</Link>
                </div>
                {(item.variants.length > 0 || item.tags.length > 0) && (
                  <div className="flex items-center gap-1.5">
                    {item.variants.slice(0, 3).map((variant) => (
                      // eslint-disable-next-line @next/next/no-img-element -- static example picture
                      <img key={variant.id} src={variant.image} alt={`같은 구도 다른 그림: ${variant.title}`} title={variant.title} loading="lazy" className="h-7 w-7 rounded-md object-cover" />
                    ))}
                    {item.variants.length > 0 && <span className="text-[10px] text-[var(--muted)]">같은 구도 +{item.variants.length}</span>}
                    {item.tags.length > 0 && <span className="ml-auto truncate text-[10px] text-[var(--muted)]">{item.tags.map((tag) => `#${tag}`).join(" ")}</span>}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
