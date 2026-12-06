"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Eye, Heart, Repeat2, Wand2 } from "lucide-react";
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { toast } from "sonner";
import { PoseSilhouette } from "@/components/pose-editor/workshop/pose-silhouette";
import { PAINT_STYLES } from "@/lib/pose/paint-styles";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";
import { EXAMPLE_PICTURES, exampleCardImage, picturesFor, SITUATIONS } from "@/lib/home/example-feed";
import { compositionCountsQuery, feedQuery, queryKeys, sessionQuery, type FeedItem, type FeedPage } from "@/lib/data/queries";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { useNearEnd } from "@/lib/ui/use-near-end";
import { mergePages } from "@/lib/feed/pagination";
import { AuthorLink } from "@/components/profile/creator-avatar";
import type { PublicAuthor } from "@/lib/feed/creator";
import { compositionInfo } from "./composition-info";
import { FeedDetailView, detailPath, resultTitle, silhouetteOf, targetFromSlug, type DetailTarget } from "./feed-detail";

const SORTS = [{ id: "popular", label: "인기" }, { id: "rising", label: "급상승" }, { id: "latest", label: "최신" }] as const;
type Sort = (typeof SORTS)[number]["id"];
const FILTERS = ["전체", ...SITUATIONS, "2인"] as const;
type Filter = (typeof FILTERS)[number];

type Card = {
  key: string;
  kind: "example" | "result" | "pose";
  target: DetailTarget;
  title: string;
  image: string | null;
  imageSrcSet?: string;
  ratio?: number;
  figures: SilhouetteFigure[];
  href: string;
  useKey: string;
  /** "캐릭터 · 그림 스타일 · 자세" under the title (after the author on shared cards). */
  byline: string;
  /** Shared cards: the public author (QA-10), linking to their profile. */
  author?: { value: PublicAuthor | null; fallback: string };
  tags: string[];
  search: string[];
  shared?: FeedItem;
  variants: { id: string; image: string; imageSrcSet: string; title: string }[];
};

// Mirrors the 2/3/4-column layout and the padded max-w-6xl parent.
const EXAMPLE_CARD_SIZES = "(min-width: 72rem) 16.6875rem, (min-width: 64rem) calc(25vw - 21px), (min-width: 48rem) calc(33.333vw - 24px), (min-width: 40rem) calc(50vw - 30px), calc(50vw - 22px)";

const EXAMPLE_CARDS: Card[] = EXAMPLE_PICTURES.flatMap((picture) => {
  const info = compositionInfo(picture.key);
  if (!info) return [];
  const image = exampleCardImage(picture);
  return [{
    key: `example-${picture.id}`, kind: "example" as const, target: { kind: "example" as const, pictureId: picture.id },
    title: picture.title, image: image.src, imageSrcSet: image.srcSet, ratio: picture.ratio, figures: info.figures, href: info.href, useKey: picture.key,
    byline: `${picture.cast.join(" · ")} · ${PAINT_STYLES[picture.style].label} · ${info.label}`, tags: picture.tags,
    search: [picture.title, info.label, PAINT_STYLES[picture.style].label, ...picture.tags],
    variants: picturesFor(picture.key).filter((other) => other.id !== picture.id).map((other) => ({ id: other.id, image: exampleCardImage(other).src, imageSrcSet: exampleCardImage(other).srcSet, title: other.title })),
  }];
});

function sharedCard(item: FeedItem): Card {
  // Older answers (before migration 0012) have no author: keep the old wording, without a link.
  const author = { value: item.author ?? null, fallback: item.mine ? "내 작품" : "클릭툰 작가" };
  if (item.kind === "result") {
    const style = item.settings.style ? PAINT_STYLES[item.settings.style].label : null;
    const title = resultTitle(item.settings, item.figures.length);
    return {
      key: `result-${item.id}`, kind: "result", target: { kind: "item", id: item.id }, title, image: item.image, figures: silhouetteOf(item.figures),
      href: `/workshop?from=${item.id}&mode=composition`, useKey: `result:${item.id}`,
      byline: [style, item.figures.length >= 2 ? "2인 구도" : "1인 구도"].filter(Boolean).join(" · "), author, tags: item.tags,
      search: [title, style ?? "", ...item.tags], shared: item, variants: [],
    };
  }
  const figures: SilhouetteFigure[] = item.scope === "figure" ? [{ pose: item.pose }] : item.scope === "scene" ? silhouetteOf(item.figures) : [];
  return {
    key: `pose-${item.id}`, kind: "pose", target: { kind: "item", id: item.id }, title: item.name, image: item.thumbUrl ?? null, figures,
    href: `/workshop?saved=${item.id}`, useKey: `saved:${item.id}`, byline: "자세", author, tags: item.tags,
    search: [item.name, item.description ?? "", ...item.tags], shared: item, variants: [],
  };
}

const matches = (words: string[], texts: string[]) => !words.length || words.some((word) => texts.some((text) => text.toLowerCase().includes(word)));

/**
 * 다른 사람들의 결과물 (H5, 11-26 plan A): public results and public saved
 * poses in one ranking (인기 = 7-day uses x 3 + likes, 급상승 = 24-hour uses,
 * 최신), then operator examples. Poses are smaller and quieter than results.
 * Hovering a card shows "이 구도로 만들기", likes and uses; the picture opens
 * the detail window at /feed/{id}.
 */
export function CompositionFeed({ query }: { query: string }) {
  const [sort, setSort] = useState<Sort>("popular");
  const [filter, setFilter] = useState<Filter>("전체");
  const [open, setOpen] = useState<DetailTarget | null>(null);
  const hydrated = useHydrated();
  const client = useQueryClient();
  const signedIn = !!useQuery(sessionQuery).data;
  const feed = useInfiniteQuery(feedQuery(sort));
  const sharedCards = (hydrated && feed.data ? mergePages(feed.data.pages) : []).map(sharedCard);
  // Skeletons until the server answers the first page (and before hydration, to match the server HTML).
  const firstLoading = !hydrated || feed.isPending;
  const morePages = hydrated && feed.hasNextPage;
  const sentinel = useNearEnd<HTMLLIElement>(() => void feed.fetchNextPage(), morePages && !feed.isFetchingNextPage && !feed.isFetchNextPageError);
  const keys = [...new Set([...EXAMPLE_CARDS, ...sharedCards].map((card) => card.useKey))];
  const counts = useQuery(compositionCountsQuery(keys)).data ?? {};
  const uses = (card: Card) => card.shared?.uses ?? counts[card.useKey] ?? 0;

  // Operator examples close the list: they would jump around if shown while pages still arrive.
  const examples = morePages || feed.isFetchingNextPage ? []
    : sort === "latest" ? EXAMPLE_CARDS
    : [...EXAMPLE_CARDS].sort((a, b) => (counts[b.useKey] ?? 0) - (counts[a.useKey] ?? 0));
  const words = query.trim().toLowerCase().split(/\s+/).filter((word) => word.length > 1);
  const visible = [...sharedCards, ...examples].filter((card) =>
    (filter === "전체" || (filter === "2인" ? card.figures.length >= 2 : card.tags.includes(filter)))
    && matches(words, card.search));

  // The detail window has its own address (/feed/{id}) so refresh and shared links open it too.
  const show = useCallback((target: DetailTarget, replace = false) => {
    setOpen(target);
    if (replace) window.history.replaceState({ feedDetail: true }, "", detailPath(target));
    else window.history.pushState({ feedDetail: true }, "", detailPath(target));
  }, []);
  const close = useCallback(() => {
    setOpen(null);
    if (window.location.pathname.startsWith("/feed/")) {
      if (window.history.state?.feedDetail) window.history.back();
      else window.history.replaceState(null, "", "/");
    }
  }, []);
  useEffect(() => {
    const onPop = () => setOpen(window.location.pathname.startsWith("/feed/") ? targetFromSlug(window.location.pathname.slice("/feed/".length)) : null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [open]);
  const openIndex = open ? visible.findIndex((card) => detailPath(card.target) === detailPath(open)) : -1;

  async function toggleLike(item: FeedItem) {
    if (!signedIn) { toast.info("로그인하면 좋아요를 남길 수 있어요."); return; }
    const key = queryKeys.feed(sort);
    const flip = (liked: boolean) => client.setQueryData<InfiniteData<FeedPage, string | null>>(key, (data) => data && {
      ...data,
      pages: data.pages.map((page) => ({ ...page, items: page.items.map((entry) => entry.id === item.id ? { ...entry, liked, likes: entry.likes + (liked ? 1 : -1) } : entry) })),
    });
    flip(!item.liked);
    const url = item.kind === "result" ? `/api/generations/${item.id}/like` : `/api/saved-poses/${item.id}/like`;
    const response = await fetch(url, { method: item.liked ? "DELETE" : "POST" }).catch(() => null);
    if (!response?.ok) { flip(item.liked); toast.error("좋아요를 반영하지 못했어요."); }
  }

  return (
    <section id="feed" aria-labelledby="feed-title" className="scroll-mt-20 space-y-4">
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
              className={`rounded-full px-3 py-1 text-[11px] transition ${filter === item ? "bg-[var(--accent)]/15 font-medium text-[var(--accent)]" : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--foreground)]"}`}>{item}</button>
          ))}
        </div>
      </div>
      {visible.length === 0 && !firstLoading && !feed.isFetchingNextPage && !morePages ? (
        <div className="space-y-3 rounded-2xl bg-[var(--surface)] p-8 text-center">
          <p className="text-sm text-[var(--muted)]">{query ? `"${query}"에 맞는 결과물이 없어요.` : "찾는 결과물이 없어요."}</p>
          <Link href="/workshop" className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] transition hover:opacity-90">
            <Wand2 size={15} aria-hidden="true" /> 이 장면을 직접 만들어 보세요 → 포즈 작업실
          </Link>
        </div>
      ) : (
        <ul aria-busy={firstLoading || feed.isFetchingNextPage} className="columns-2 gap-3 md:columns-3 lg:columns-4">
          {visible.map((card) => <FeedCard key={card.key} card={card} uses={uses(card)} onOpen={() => show(card.target)} onLike={toggleLike} />)}
          {(firstLoading || feed.isFetchingNextPage) && Array.from({ length: firstLoading ? FIRST_SKELETONS : NEXT_SKELETONS }, (_, index) => <FeedCardSkeleton key={`skeleton-${index}`} index={index} />)}
          {morePages && <li ref={sentinel} aria-hidden="true" className="h-px break-inside-avoid" />}
        </ul>
      )}
      {feed.isFetchNextPageError && (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-3 rounded-2xl bg-[var(--surface)] p-4 text-sm text-[var(--muted)]">
          <span>결과물을 더 불러오지 못했어요.</span>
          <button type="button" onClick={() => void feed.fetchNextPage()}
            className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--foreground)] transition hover:border-[var(--accent)]">다시 불러오기</button>
        </div>
      )}
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-6" onMouseDown={close}>
          <FeedDetailView target={open} variant="modal" onClose={close}
            onPrev={openIndex > 0 ? () => show(visible[openIndex - 1].target, true) : undefined}
            onNext={openIndex >= 0 && openIndex < visible.length - 1 ? () => show(visible[openIndex + 1].target, true) : undefined} />
        </div>
      )}
    </section>
  );
}

const FIRST_SKELETONS = 8;
const NEXT_SKELETONS = 4;
// A few card heights so the columns look like the real masonry while loading.
const SKELETON_RATIOS = ["3 / 4", "1 / 1", "4 / 5", "3 / 4"];

/** Placeholder with the card's shape: picture, title and author lines. */
function FeedCardSkeleton({ index }: { index: number }) {
  return (
    <li aria-hidden="true" className="mb-3 break-inside-avoid overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="animate-pulse bg-[var(--surface-2)] motion-reduce:animate-none" style={{ aspectRatio: SKELETON_RATIOS[index % SKELETON_RATIOS.length] }} />
      <div className="space-y-2 p-3">
        <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--foreground)]/10 motion-reduce:animate-none" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-[var(--foreground)]/10 motion-reduce:animate-none" />
      </div>
    </li>
  );
}

function FeedCard({ card, uses, onOpen, onLike }: { card: Card; uses: number; onOpen: () => void; onLike: (item: FeedItem) => void }) {
  const pose = card.kind === "pose";
  const item = card.shared;
  return (
    <li className={`group mb-3 break-inside-avoid overflow-hidden rounded-2xl border bg-[var(--surface)] transition hover:border-[var(--accent)] ${pose ? "border-dashed border-[var(--border)]" : "border-[var(--border)]"}`}>
      <div className={`relative ${pose ? "aspect-[4/3] bg-[var(--surface-2)]/60" : "bg-[var(--surface-2)]"}`} style={!pose && card.ratio ? { aspectRatio: String(card.ratio) } : undefined}>
        <button type="button" onClick={onOpen} aria-label={`${card.title} ${pose ? "원작자 정보" : "디렉팅"} 보기`} className="block h-full w-full">
          {card.image && !pose
            // eslint-disable-next-line @next/next/no-img-element -- static example or signed storage URL
            ? <img src={card.image} srcSet={card.imageSrcSet} sizes={card.imageSrcSet ? EXAMPLE_CARD_SIZES : undefined} alt={card.title} loading="lazy" draggable={false} onContextMenu={(event) => event.preventDefault()} className={card.ratio ? "absolute inset-0 h-full w-full object-cover" : "block w-full"} />
            : card.image
              // eslint-disable-next-line @next/next/no-img-element -- signed pose thumbnail
              ? <img src={card.image} alt={card.title} loading="lazy" className="absolute inset-0 h-full w-full object-contain p-3" />
              : <span className="absolute inset-0 flex items-center justify-center"><PoseSilhouette figures={card.figures} className="h-3/4 w-3/4 text-[#4c7df0]/80" /></span>}
        </button>
        {card.kind === "example" && <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/55 px-2 py-1 text-[10px] text-white">운영 예시</span>}
        {pose && <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-[var(--background)]/90 px-2 py-1 text-[10px] text-[var(--muted)]">자세</span>}
        {/* Hover layer: darker towards the bottom, the eye in the middle, counts at the bottom. */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/5 via-black/20 to-black/65 opacity-0 transition group-hover:opacity-100" />
        <button type="button" onClick={onOpen} aria-label="디렉팅 보기" title={pose ? "원작자 정보 보기" : "디렉팅 보기"}
          className="peer absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 text-white drop-shadow transition group-hover:block focus-visible:block">
          <Eye size={30} aria-hidden="true" />
        </button>
        <span role="tooltip" className="pointer-events-none absolute left-1/2 top-[calc(50%+24px)] hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-[#1a1523] px-2 py-1 text-[11px] text-white peer-hover:block">{pose ? "원작자 정보 보기" : "디렉팅 보기"}</span>
        <Link href={card.href} aria-label={`${card.title} 구도로 만들기`}
          className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-1 text-[11px] font-semibold text-[var(--accent-fg)] shadow transition [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 sm:px-3 sm:py-2 sm:text-xs">
          <Repeat2 size={12} aria-hidden="true" /><span className="[@media(hover:none)]:hidden">이 구도로 만들기</span><span className="[@media(hover:hover)]:hidden">이 구도로</span>
        </Link>
        <div className="absolute inset-x-2 bottom-2 flex items-center gap-3 text-[11px] text-white opacity-0 transition group-hover:opacity-100">
          {item && (
            <button type="button" onClick={() => onLike(item)} disabled={item.mine} aria-pressed={item.liked} aria-label={`좋아요 ${item.likes}개`}
              className={`flex items-center gap-1 disabled:opacity-70 ${item.liked ? "text-[#ff8fa0]" : "hover:text-[#ff8fa0]"}`}>
              <Heart size={13} fill={item.liked ? "currentColor" : "none"} aria-hidden="true" /> {item.likes}
            </button>
          )}
          <span className="flex items-center gap-1"><Repeat2 size={13} aria-hidden="true" /> 이 구도로 {uses}</span>
        </div>
      </div>
      <div className={pose ? "space-y-1 p-3" : "space-y-1 p-3"}>
        <p className={`truncate font-semibold ${pose ? "text-xs" : "text-sm"}`}>{card.title}</p>
        {card.author ? (
          <p className="flex min-w-0 items-center gap-1 text-[11px] text-[var(--muted)]">
            <AuthorLink author={card.author.value} fallback={card.author.fallback} className="max-w-[60%] shrink-0" />
            <span aria-hidden="true">·</span><span className="truncate">{card.byline}</span>
          </p>
        ) : (
          <p className="flex items-center gap-1 truncate text-[11px] text-[var(--muted)]">
            <span className="h-4 w-4 shrink-0 rounded-full bg-[var(--surface-2)]" aria-hidden="true" />{card.byline}
          </p>
        )}
        {(card.variants.length > 0 || card.tags.length > 0) && (
          <div className="flex items-center gap-1">
            {card.variants.slice(0, 3).map((variant) => (
              // eslint-disable-next-line @next/next/no-img-element -- static example picture
              <img key={variant.id} src={variant.image} srcSet={variant.imageSrcSet} sizes="28px" alt={`같은 구도 다른 그림: ${variant.title}`} title={variant.title} loading="lazy" className="h-7 w-7 rounded-md object-cover" />
            ))}
            {card.variants.length > 0 && <span className="text-[10px] text-[var(--muted)]">같은 구도 +{card.variants.length}</span>}
            {card.tags.length > 0 && <span className="ml-auto truncate text-[10px] text-[var(--muted)]">{card.tags.map((tag) => `#${tag}`).join(" ")}</span>}
          </div>
        )}
      </div>
    </li>
  );
}
