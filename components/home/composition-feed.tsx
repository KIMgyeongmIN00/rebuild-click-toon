"use client";

import { useT } from "@/lib/i18n/client";
import type { Translate } from "@/lib/i18n/translate";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import Link from "next/link";
import { Eye, Heart, Repeat2, Wand2 } from "lucide-react";
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/ui/toast";
import { PoseSilhouette } from "@/components/pose-editor/workshop/pose-silhouette";
import { PAINT_STYLES } from "@/lib/pose/paint-styles";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";
import { EXAMPLE_PICTURES, exampleCardImage, exampleMarkImage, picturesFor, SITUATIONS } from "@/lib/home/example-feed";
import { compositionCountsQuery, feedQuery, queryKeys, sessionQuery, type FeedItem, type FeedPage } from "@/lib/data/queries";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { useNearEnd } from "@/lib/ui/use-near-end";
import { FEED_PAGE_SIZE, feedViewPath, mergePages, type FeedPeriod, type FeedSort, type FeedView } from "@/lib/feed/pagination";
import { GENRE_IDS, GENRE_LABELS } from "@/lib/feed/genres";
import { cardImageUrl } from "@/lib/feed/public-images";
import { countKeys, sharedUseKey } from "@/lib/feed/count-keys";
import { pickSuggestions, searchWords, shouldSuggest } from "@/lib/feed/suggestions";
import { FEATURED_DUO_IDS, RECOMMENDED_POSE_IDS } from "@/lib/pose/home-compositions";
import { ULTIMATE_DUO_PRESETS } from "@/components/pose-editor/ultimate-duo-presets";
import { ULTIMATE_RIG_PRESETS } from "@/lib/pose/ultimate-rig-presets";
import { CARD_CAPTION_HEIGHT, DEFAULT_ASPECT, PICTURE_BOX_WIDTH, POSE_CARD_RATIO, cardBox, feedLayout, safeRatio } from "@/lib/feed/card-box";
import { AuthorLink } from "@/components/profile/creator-avatar";
import type { PublicAuthor } from "@/lib/feed/creator";
import type { HomeFeed } from "@/lib/server/home-feed";
import { compositionInfo } from "./composition-info";
import { FeedDetailView, MakeWindow, detailPath, resultTitle, silhouetteOf, targetFromSlug, type DetailTarget } from "./feed-detail";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { Button, ButtonLink } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";
import { EmptyState } from "@/components/ui/empty-state";

const SORTS = [{ id: "latest", label: "최신" }, { id: "popular", label: "인기" }] as const satisfies { id: FeedSort; label: string }[];
const PERIODS = [{ id: "week", label: "이번 주" }, { id: "month", label: "이번 달" }, { id: "all", label: "전체 기간" }] as const satisfies { id: FeedPeriod; label: string }[];
/** Before bootstrap/0034 there are no genres: the examples' situations filter the list instead. */
const FILTERS = ["전체", ...SITUATIONS, "2인"] as const;
type Filter = (typeof FILTERS)[number];

type Card = {
  key: string;
  /** "preset": a default composition without a picture, offered only as a suggestion. */
  kind: "example" | "result" | "pose" | "preset";
  /** null: no detail window, the picture opens the workroom. */
  target: DetailTarget | null;
  title: string;
  image: string | null;
  imageSrcSet?: string;
  /** Picture width / height: fixes the box before the image loads. */
  ratio: number;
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
  variants: { id: string; image: string; title: string }[];
};

// Mirrors the 2/3/4-column layout and the padded max-w-6xl parent.
const EXAMPLE_CARD_SIZES = "(min-width: 72rem) 16.6875rem, (min-width: 64rem) calc(25vw - 21px), (min-width: 48rem) calc(33.333vw - 24px), (min-width: 40rem) calc(50vw - 30px), calc(50vw - 22px)";

const EXAMPLE_CARDS: Card[] = EXAMPLE_PICTURES.flatMap((picture) => {
  const info = compositionInfo(picture.key);
  if (!info) return [];
  const image = exampleCardImage(picture);
  return [{
    key: `example-${picture.id}`, kind: "example" as const, target: { kind: "example" as const, pictureId: picture.id },
    title: picture.title, image: image.src, imageSrcSet: image.srcSet, ratio: safeRatio(picture.ratio), figures: info.figures, href: info.href, useKey: picture.key,
    byline: `${picture.cast.join(" · ")} · ${PAINT_STYLES[picture.style].label} · ${info.label}`, tags: picture.tags,
    search: [picture.title, info.label, PAINT_STYLES[picture.style].label, ...picture.tags],
    variants: picturesFor(picture.key).filter((other) => other.id !== picture.id).map((other) => ({ id: other.id, image: exampleMarkImage(other), title: other.title })),
  }];
});

const EXAMPLE_USE_KEYS = EXAMPLE_CARDS.map((card) => card.useKey);

function sharedCard(t: Translate, item: FeedItem): Card {
  // Older answers (before migration 0012) have no author: keep the old wording, without a link.
  const author = { value: item.author ?? null, fallback: item.mine ? t("내 작품") : t("클릭툰 작가") };
  if (item.kind === "result") {
    const style = item.settings.style ? t(PAINT_STYLES[item.settings.style].label) : null;
    const title = resultTitle(t, item.settings, item.figures.length, item.title);
    return {
      key: `result-${item.id}`, kind: "result", target: { kind: "item", id: item.id }, title, image: cardImageUrl(item.image), ratio: safeRatio(item.aspect), figures: silhouetteOf(item.figures),
      href: `/workshop?from=${item.id}&mode=composition`, useKey: sharedUseKey(item),
      byline: [style, item.figures.length >= 2 ? t("2인 구도") : t("1인 구도")].filter(Boolean).join(" · "), author, tags: item.tags,
      search: [title, style ?? "", ...item.tags], shared: item, variants: [],
    };
  }
  const figures: SilhouetteFigure[] = item.scope === "figure" ? [{ pose: item.pose }] : item.scope === "scene" ? silhouetteOf(item.figures) : [];
  return {
    key: `pose-${item.id}`, kind: "pose", target: { kind: "item", id: item.id }, title: item.name, image: item.thumbUrl ?? null, ratio: POSE_CARD_RATIO, figures,
    href: `/workshop?saved=${item.id}`, useKey: sharedUseKey(item), byline: t("자세"), author, tags: item.tags,
    search: [item.name, item.description ?? "", ...item.tags], shared: item, variants: [],
  };
}

/** Default compositions no example is drawn on (악수, …), editorial picks first. */
const PRESET_KEYS = [...new Set([
  ...FEATURED_DUO_IDS.map((id) => `duo:${id}`),
  ...RECOMMENDED_POSE_IDS.map((id) => `preset:${id}`),
  ...ULTIMATE_DUO_PRESETS.map((preset) => `duo:${preset.id}`),
  ...ULTIMATE_RIG_PRESETS.map((preset) => `preset:${preset.id}`),
])].filter((key) => !picturesFor(key).length);

function presetCard(t: Translate, key: string): Card[] {
  const info = compositionInfo(key);
  if (!info) return [];
  return [{
    key, kind: "preset", target: null, title: t(info.label), image: null, ratio: POSE_CARD_RATIO, figures: info.figures, href: info.href, useKey: key,
    byline: info.figures.length >= 2 ? t("2인 구도") : t("{0} · 1인 구도", t(info.group)), tags: [], search: [info.label], variants: [],
  }];
}

const matches = (words: string[], texts: string[]) => !words.length || words.some((word) => texts.some((text) => text.toLowerCase().includes(word)));

/** When the server page a query cache last took was read (HomeFeed.at). */
const takenAt = new WeakMap<QueryClient, number>();

/**
 * 다른 사람들의 결과물 (H5): public results and public saved poses, newest first (최신) or by how many
 * people made their own picture from it in a period (인기), in one genre or all. The view is kept in the
 * address. Operator examples have no genre and close the list only under 전체. Poses are smaller and quieter than results.
 * Hovering a card shows "이 구도로 만들기", likes and uses; the picture opens
 * the detail window at /feed/{id}. A search that finds nothing offers other
 * compositions under "이런 포즈는 어때요?" (lib/feed/suggestions.ts).
 */
export function CompositionFeed({ first, view: initialView, query = "" }: {
  /** The view in the address of this visit. */
  view: FeedView;
  /** Its first page, read by the server for this visit with my likes. null: the browser loads it. */
  first: HomeFeed | null;
  /** [현재 미사용 · 추후 사용] scene-search.tsx의 검색어. 2026-12-26부터 넘기는 화면이 없다. */
  query?: string;
}) {
  const t = useT();
  const [view, setView] = useState(initialView);
  const { sort, genre } = view;
  const changeView = (next: Partial<FeedView>) => {
    const changed = { ...view, ...next };
    setView(changed);
    window.history.replaceState(null, "", feedViewPath(changed));
  };
  const [filter, setFilter] = useState<Filter>("전체");
  const [open, setOpen] = useState<DetailTarget | null>(null);
  const hydrated = useHydrated();
  const client = useQueryClient();
  const signedIn = !!useQuery(sessionQuery).data;
  // The server's first page goes into the query cache once. A newer one replaces the list; the one already
  // taken (Back to the home, or after a sign-out cleared the cache) does not undo what the browser has.
  const [seeded] = useState(() => {
    if (first && first.at > (takenAt.get(client) ?? 0)) {
      takenAt.set(client, first.at);
      client.setQueryData<InfiniteData<FeedPage, string | null>>(queryKeys.feed(first.view), { pages: [{ items: first.items, next: first.next, filters: first.filters }], pageParams: [null] });
      client.setQueryData(compositionCountsQuery(countKeys(EXAMPLE_USE_KEYS, first.items)).queryKey, first.counts);
    }
    return !!first;
  });
  // The opening view is read once per visit: no refresh on focus or after 30 seconds, so cards never change places while
  // someone looks at them. The next visit brings the new ranking.
  const feed = useInfiniteQuery({ ...feedQuery(view), ...(seeded && view === initialView ? { staleTime: Infinity } : {}) });
  // Known from any page; the next view's first page is still on its way when the chips are drawn.
  const [knownFilters, setKnownFilters] = useState(first?.filters ?? true);
  const filters = feed.data?.pages[0]?.filters ?? knownFilters;
  if (filters !== knownFilters) setKnownFilters(filters);
  const ready = hydrated || seeded;
  const sharedItems = ready && feed.data ? mergePages(feed.data.pages) : [];
  const sharedCards = sharedItems.map((item) => sharedCard(t, item));
  // Placeholders until a first page is there (and before hydration without one, to match the server HTML).
  const firstLoading = !ready || feed.isPending;
  const morePages = ready && feed.hasNextPage;
  const sentinel = useNearEnd<HTMLLIElement>(() => void feed.fetchNextPage(), morePages && !feed.isFetchingNextPage && !feed.isFetchNextPageError);
  // Shared cards bring their own count (`uses`), so the count request does not grow with the feed.
  const keys = countKeys(EXAMPLE_USE_KEYS, sharedItems);
  const counts = useQuery(compositionCountsQuery(keys)).data ?? first?.counts ?? {};
  const uses = (card: Card) => card.shared?.uses ?? counts[card.useKey] ?? 0;

  // Operator examples close the list: they would jump around if shown while pages still arrive.
  // Their order stays as the page opened; the numbers on the cards follow the minute-by-minute counts.
  const exampleCounts = first?.counts ?? counts;
  const examples = firstLoading || morePages || feed.isFetchingNextPage || genre ? []
    : sort === "latest" ? EXAMPLE_CARDS
    : [...EXAMPLE_CARDS].sort((a, b) => (exampleCounts[b.useKey] ?? 0) - (exampleCounts[a.useKey] ?? 0));
  const words = searchWords(query);
  const named = examples.map((card) => ({ ...card, title: t(card.title), variants: card.variants.map((other) => ({ ...other, title: t(other.title) })) }));
  const visible = [...sharedCards, ...named].filter((card) =>
    (filters || filter === "전체" || (filter === "2인" ? card.figures.length >= 2 : card.tags.includes(filter)))
    && matches(words, card.search));
  const noResults = visible.length === 0 && !firstLoading && !feed.isFetchingNextPage && !morePages;
  const suggesting = shouldSuggest({ query, results: visible.length, loading: !noResults, error: feed.isError });
  const presetCounts = useQuery(compositionCountsQuery(suggesting ? PRESET_KEYS : []));
  const suggestions = suggesting && !presetCounts.isLoading
    ? pickSuggestions(query, [...sharedCards, ...examples, ...PRESET_KEYS.flatMap((key) => presetCard(t, key))].map((card) => {
      const info = compositionInfo(card.useKey);
      const used = card.shared?.uses ?? presetCounts.data?.[card.useKey] ?? counts[card.useKey] ?? 0;
      return {
        // The small "same composition" pictures are left out so a suggestion loads one picture.
        card: { ...card, variants: [] }, uses: used,
        key: card.useKey, texts: [...card.search, ...(info ? [info.label, info.group, info.hint ?? ""] : [])],
        figureCount: card.figures.length, popularity: used * 3 + (card.shared?.likes ?? 0), fullSize: card.kind === "result" && !!card.image,
      };
    }))
    : [];
  // The detail window steps through whichever cards are on screen.
  const browsable = (visible.length ? visible : suggestions.map((item) => item.card)).flatMap((card) => card.target ? [card.target] : []);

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
      else window.history.replaceState(null, "", feedViewPath(view));
    }
  }, [view]);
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
  const [making, setMaking] = useState<DetailTarget | null>(null);
  const closeMaking = useCallback(() => setMaking(null), []);
  const openIndex = open ? browsable.findIndex((target) => detailPath(target) === detailPath(open)) : -1;

  async function toggleLike(item: FeedItem) {
    if (!signedIn) { toast.info(t("로그인하면 좋아요를 남길 수 있어요.")); return; }
    const key = queryKeys.feed(view);
    const flip = (liked: boolean) => client.setQueryData<InfiniteData<FeedPage, string | null>>(key, (data) => data && {
      ...data,
      pages: data.pages.map((page) => ({ ...page, items: page.items.map((entry) => entry.id === item.id ? { ...entry, liked, likes: entry.likes + (liked ? 1 : -1) } : entry) })),
    });
    flip(!item.liked);
    const url = item.kind === "result" ? `/api/generations/${item.id}/like` : `/api/saved-poses/${item.id}/like`;
    const response = await fetch(url, { method: item.liked ? "DELETE" : "POST" }).catch(() => null);
    if (!response?.ok) { flip(item.liked); toast.error(FRIENDLY.likeFailed); }
  }

  return (
    <section id="feed" aria-labelledby="feed-title" className="scroll-mt-20 space-y-4">
      <FeedHeader view={view} filters={filters} filter={filter} onView={changeView} onFilter={setFilter} />
      {noResults ? (
        <div className="space-y-6">
          <EmptyState action={genre
            ? <Button variant="outline" type="button" onClick={() => changeView({ genre: null })}>{t("전체 작품 보기")}</Button>
            : <ButtonLink href="/workshop">
              <Wand2 size={15} aria-hidden="true" /> {t("이 장면을 직접 만들어 보세요 → 포즈 작업실")}
            </ButtonLink>}>
            {query ? t("\"{0}\"에 맞는 결과물이 없어요.", query) : genre ? t("아직 작품이 없어요.") : t("찾는 결과물이 없어요.")}
          </EmptyState>
          {suggestions.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold">{t("이런 포즈는 어때요?")}</h2>
              <FeedColumns sentinel={null} skeletons={0}
                cards={suggestions.map(({ card, uses: used }) => ({ key: card.key, ratio: card.ratio, node: <FeedCard card={card} uses={used} eager={false} onOpen={() => card.target && show(card.target)} onMake={() => setMaking(card.target)} onLike={toggleLike} /> }))} />
            </div>
          )}
        </div>
      ) : (
        <div aria-busy={firstLoading || feed.isFetchingNextPage}>
          <FeedColumns sentinel={morePages ? sentinel : null}
            cards={visible.map((card, index) => ({ key: card.key, ratio: card.ratio, node: <FeedCard card={card} uses={uses(card)} eager={index < EAGER_CARDS} onOpen={() => card.target && show(card.target)} onMake={() => setMaking(card.target)} onLike={toggleLike} /> }))}
            skeletons={firstLoading || (morePages && !feed.isFetchNextPageError) ? FEED_PAGE_SIZE : 0} />
        </div>
      )}
      {feed.isFetchNextPageError && (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-3 rounded-lg bg-[var(--surface)] p-4 text-sm text-[var(--muted)]">
          <span>{t("결과물을 더 불러오지 못했어요.")}</span>
          <Button variant="outline" size="sm" type="button" onClick={() => void feed.fetchNextPage()}
            >{t("다시 불러오기")}</Button>
        </div>
      )}
      {making && <MakeWindow target={making} onClose={closeMaking} />}
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--backdrop)] sm:items-center sm:p-6" onMouseDown={close}>
          <FeedDetailView target={open} variant="modal" onClose={close}
            onPrev={openIndex > 0 ? () => show(browsable[openIndex - 1], true) : undefined}
            onNext={openIndex >= 0 && openIndex < browsable.length - 1 ? () => show(browsable[openIndex + 1], true) : undefined} />
        </div>
      )}
    </section>
  );
}

/** Chips stay on one line and slide sideways when they do not fit. The 4px inset keeps rings and focus outlines from being cut. */
const CHIP_ROW = "flex gap-2 overflow-x-auto overscroll-x-contain py-1 -my-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 [&>*]:whitespace-nowrap";

type FeedHeaderProps = { view: FeedView; filters: boolean; filter: Filter; onView: (next: Partial<FeedView>) => void; onFilter: (filter: Filter) => void };

function FeedHeader({ view, filters, filter, onView, onFilter }: FeedHeaderProps) {
  const t = useT();
  return (
    <div className="space-y-3">
      {/* The page's only top heading: read aloud and indexed, not shown. */}
      <h1 id="feed-title" className="sr-only">{t("다른 사람들의 결과물")}</h1>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div role="tablist" aria-label={t("피드 정렬")} className="flex gap-2">
          {SORTS.map((item) => (
            <ChoiceButton look="chip" selected={view.sort === item.id} key={item.id} type="button" role="tab" aria-selected={view.sort === item.id} onClick={() => onView({ sort: item.id })}
              >{t(item.label)}</ChoiceButton>
          ))}
        </div>
        {filters && view.sort === "popular" && (
          <div role="radiogroup" aria-label={t("인기 기간")} className="flex gap-2">
            {PERIODS.map((item) => (
              <ChoiceButton look="chip" selected={view.period === item.id} key={item.id} type="button" role="radio" aria-checked={view.period === item.id} onClick={() => onView({ period: item.id })}
                >{t(item.label)}</ChoiceButton>
            ))}
          </div>
        )}
      </div>
      <div role={filters ? "radiogroup" : "group"} aria-label={filters ? t("장르") : t("상황")} className={`${CHIP_ROW} -mx-4 px-4 sm:-mx-6 sm:px-6`}>
        {filters ? [null, ...GENRE_IDS].map((id) => (
          <ChoiceButton look="chip" selected={view.genre === id} key={id ?? "all"} type="button" role="radio" aria-checked={view.genre === id} onClick={() => onView({ genre: id })}
            >{id ? t(GENRE_LABELS[id]) : t("전체")}</ChoiceButton>
        )) : FILTERS.map((item) => (
          <ChoiceButton look="chip" selected={filter === item} key={item} type="button" aria-pressed={filter === item} onClick={() => onFilter(item)}
            >{t(item)}</ChoiceButton>
        ))}
      </div>
    </div>
  );
}

const ignore = () => {};

/** The feed's shape while the server reads it: same header, a page of skeletons. It asks for nothing. */
export function FeedPlaceholder({ view }: { view: FeedView }) {
  return (
    <section aria-labelledby="feed-title" aria-busy="true" className="space-y-4">
      <FeedHeader view={view} filters filter="전체" onView={ignore} onFilter={ignore} />
      <FeedColumns cards={[]} skeletons={FEED_PAGE_SIZE} sentinel={null} />
    </section>
  );
}

const EAGER_CARDS = 4;

type PlacedCard = { key: string; ratio: number; node: ReactNode };

/** The position of the card being drawn, for its own <li>. */
const CardSpot = createContext<CSSProperties>({});
const SPOT = "absolute left-[var(--l2)] top-[var(--t2)] w-[var(--w2)] md:left-[var(--l3)] md:top-[var(--t3)] md:w-[var(--w3)] lg:left-[var(--l4)] lg:top-[var(--t4)] lg:w-[var(--w4)]";

/**
 * 2 / 3 / 4-column masonry in plain CSS (`feedLayout`): each card goes to the shortest column by its
 * reserved height, so a card never moves when pictures load, a page is appended or the script starts,
 * and the server's HTML is already laid out for every width. The list order stays the ranking order.
 * Skeletons take the same slots (3:4 box, same caption) at the end: a whole page of them for as
 * long as more is coming, so the page does not jump when the next one lands.
 * The first one is the sentinel that asks for that page. Their keys are list positions: a new page
 * brings new skeletons instead of moving the visible ones down.
 */
function FeedColumns({ cards, skeletons, sentinel }: { cards: PlacedCard[]; skeletons: number; sentinel: Ref<HTMLLIElement> | null }) {
  const all: PlacedCard[] = [
    ...cards,
    ...Array.from({ length: skeletons }, (_, index) => ({ key: `skeleton-${cards.length + index}`, ratio: DEFAULT_ASPECT, node: <FeedCardSkeleton ref={index === 0 ? sentinel : null} /> })),
  ];
  const layout = feedLayout(all.map((card) => card.ratio));
  return (
    <div className="[container-type:inline-size]">
      <ul className="relative h-[var(--h2)] md:h-[var(--h3)] lg:h-[var(--h4)]" style={layout.list as CSSProperties}>
        {all.map((card, index) => <CardSpot key={card.key} value={layout.cards[index] as CSSProperties}>{card.node}</CardSpot>)}
      </ul>
    </div>
  );
}

/** Placeholder with the card's final shape: the same picture box (3:4) and the same fixed caption height. */
function FeedCardSkeleton({ ref }: { ref?: Ref<HTMLLIElement> }) {
  return (
    <li ref={ref} aria-hidden="true" style={useContext(CardSpot)} className={`${SPOT} overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]`}>
      <div className="animate-pulse bg-[var(--surface-2)] motion-reduce:animate-none" style={{ aspectRatio: String(DEFAULT_ASPECT) }} />
      <div className="space-y-2 overflow-hidden p-3" style={{ height: CARD_CAPTION_HEIGHT }}>
        <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--foreground)]/10 motion-reduce:animate-none" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-[var(--foreground)]/10 motion-reduce:animate-none" />
      </div>
    </li>
  );
}

/** The picture opens the detail window, or the workroom for a card that has none. */
function PictureAction({ card, onOpen, children }: { card: Card; onOpen: () => void; children: ReactNode }) {
  const t = useT();
  return card.target
    ? <Button variant="plain" type="button" onClick={onOpen} aria-label={t("{0} {1} 보기", card.title, card.kind === "pose" ? t("원작자 정보") : t("디렉팅"))} className="block h-full w-full">{children}</Button>
    : <Link href={card.href} aria-label={t("{0} 작업실에서 열기", card.title)} className="block h-full w-full">{children}</Link>;
}

const MAKE_BUTTON = "ml-auto flex h-10 min-w-0 items-center gap-1.5 px-1 text-xs font-semibold text-[var(--on-dark)] hover:underline sm:text-sm";
/** Two columns on a phone have no room for the whole English label, and below 375px for none. */
const MakeLabel = () => {
  const t = useT();
  const [whole, short] = t.locale === "en" ? ["max-sm:hidden", "sm:hidden"] : ["max-[374px]:hidden", "min-[375px]:hidden"];
  return <><Repeat2 size={16} aria-hidden="true" className="shrink-0" /><span className={`truncate ${whole}`}>{t("이 구도로 만들기")}</span><span className={short}>{t("이 구도로")}</span></>;
};

/** How often others made their own picture from this one. */
function Followers({ count }: { count: number }) {
  const t = useT();
  return <span title={t("이 구도로 만든 횟수")} aria-label={t("이 구도로 만든 횟수 {0}", count)} className="shrink-0 text-[11px] font-normal tabular-nums text-[var(--muted)]">{t("이 구도로 {0}", count)}</span>;
}

function FeedCard({ card, uses, eager, onOpen, onMake, onLike }: { card: Card; uses: number; eager: boolean; onOpen: () => void; onMake: () => void; onLike: (item: FeedItem) => void }) {
  const t = useT();
  const pose = card.kind === "pose";
  const item = card.shared;
  const [loaded, setLoaded] = useState(false);
  // A cached picture can finish before React attaches onLoad.
  const pictureRef = useRef<HTMLImageElement | null>(null);
  useEffect(() => { if (pictureRef.current?.complete) setLoaded(true); }, []);
  const box = cardBox(card.ratio, PICTURE_BOX_WIDTH);
  const loading = eager ? "eager" : "lazy";
  return (
    <li style={useContext(CardSpot)} className={`${SPOT} group overflow-hidden rounded-lg border bg-[var(--surface)] transition hover:border-[var(--accent)] ${pose ? "border-dashed border-[var(--border)]" : "border-[var(--border)]"}`}>
      <div className="relative bg-[var(--surface-2)]" style={{ aspectRatio: String(box.width / box.height) }}>
        {/* Behind the picture: a picture in the server's HTML shows before `loaded` can be set. */}
        {card.image && !loaded && <span aria-hidden="true" className="absolute inset-0 animate-pulse bg-[var(--foreground)]/5 motion-reduce:animate-none" />}
        <PictureAction card={card} onOpen={onOpen}>
          {card.image && !pose
            // eslint-disable-next-line @next/next/no-img-element -- static example or signed storage URL
            ? <img ref={pictureRef} src={card.image} srcSet={card.imageSrcSet} sizes={card.imageSrcSet ? EXAMPLE_CARD_SIZES : undefined} alt={card.title} width={box.width} height={box.height} loading={loading} decoding="async" draggable={false} onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} onContextMenu={(event) => event.preventDefault()} className="absolute inset-0 h-full w-full object-cover" />
            : card.image
              // eslint-disable-next-line @next/next/no-img-element -- public pose thumbnail
              ? <img ref={pictureRef} src={card.image} alt={card.title} width={box.width} height={box.height} loading={loading} decoding="async" onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} className="absolute inset-0 h-full w-full object-contain p-3" />
              : <span className="absolute inset-0 flex items-center justify-center"><PoseSilhouette figures={card.figures} className="h-3/4 w-3/4 text-[var(--figure-1)]/80" /></span>}
        </PictureAction>
        {card.kind === "example" && <span className="pointer-events-none absolute left-2 top-2 rounded bg-[var(--foreground)]/80 px-2 py-1 text-[10px] text-[var(--accent-fg)]">{t("운영 예시")}</span>}
        {pose && <span className="pointer-events-none absolute left-2 top-2 rounded bg-[var(--background)]/90 px-2 py-1 text-[10px] text-[var(--muted)]">{t("자세")}</span>}
        {card.kind === "preset" && <span className="pointer-events-none absolute left-2 top-2 rounded bg-[var(--background)]/90 px-2 py-1 text-[10px] text-[var(--muted)]">{t("기본 구도")}</span>}
        {/* Hover layer: the eye in the middle. */}
        <div className="pointer-events-none absolute inset-0 bg-[image:var(--gradient-scrim)] opacity-0 transition group-hover:opacity-100" />
        {card.target && <>
        <Button variant="plain" type="button" onClick={onOpen} aria-label={t("디렉팅 보기")} title={pose ? t("원작자 정보 보기") : t("디렉팅 보기")}
          className="peer absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 text-[var(--on-dark)] drop-shadow transition group-hover:block focus-visible:block">
          <Eye size={30} aria-hidden="true" />
        </Button>
        <span role="tooltip" className="pointer-events-none absolute left-1/2 top-[calc(50%+24px)] hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-[var(--foreground)] px-2 py-1 text-[11px] text-[var(--on-dark)] peer-hover:block">{pose ? t("원작자 정보 보기") : t("디렉팅 보기")}</span>
        </>}
        {/* Always there, also without hovering: likes on the left, the next step on the right. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-24 items-end gap-2 bg-[image:var(--gradient-scrim-foot)] px-2 text-xs text-[var(--on-dark)]">
          {item && (
            <Button variant="plain" type="button" onClick={() => onLike(item)} disabled={item.mine} aria-pressed={item.liked} aria-label={t("좋아요 {0}개", item.likes)}
              className={`pointer-events-auto flex h-10 shrink-0 items-center gap-1 px-1 tabular-nums ${item.liked ? "text-[var(--like)]" : "hover:text-[var(--like)]"}`}>
              <Heart size={16} fill={item.liked ? "currentColor" : "none"} aria-hidden="true" /> {item.likes}
            </Button>
          )}
          {/* A work with drawing settings opens the window; a pose alone opens the workshop. */}
          {card.kind === "result" || card.kind === "example"
            ? <Button variant="plain" type="button" onClick={onMake} title={t("같은 자세로 내 그림 만들기")} aria-label={t("{0} 구도로 만들기", card.title)} className={`pointer-events-auto ${MAKE_BUTTON}`}><MakeLabel /></Button>
            : <Link href={card.href} title={t("같은 자세로 내 그림 만들기")} aria-label={t("{0} 구도로 만들기", card.title)} className={`pointer-events-auto ${MAKE_BUTTON}`}><MakeLabel /></Link>}
        </div>
      </div>
      <div className="space-y-1 overflow-hidden p-3" style={{ height: CARD_CAPTION_HEIGHT }}>
        <p className={`flex items-baseline justify-between gap-2 font-semibold leading-5 ${pose ? "text-xs" : "text-sm"}`}><span className="min-w-0 truncate">{card.title}</span><Followers count={uses} /></p>
        {card.author ? (
          <p className="flex h-4 min-w-0 items-center gap-1 text-[11px] leading-4 text-[var(--muted)]">
            <AuthorLink author={card.author.value} fallback={card.author.fallback} className="max-w-[60%] shrink-0" />
            <span aria-hidden="true">·</span><span className="truncate">{t(card.byline)}</span>
          </p>
        ) : (
          <p className="flex h-4 min-w-0 items-center gap-1 text-[11px] leading-4 text-[var(--muted)]">
            <span className="h-4 w-4 shrink-0 rounded-full bg-[var(--surface-2)]" aria-hidden="true" /><span className="truncate">{t(card.byline)}</span>
          </p>
        )}
        {(card.variants.length > 0 || card.tags.length > 0) && (
          <div className="flex h-7 items-center gap-1">
            {card.variants.slice(0, 3).map((variant) => (
              // eslint-disable-next-line @next/next/no-img-element -- static example picture
              <img key={variant.id} src={variant.image} width={28} height={28} alt={t("같은 구도 다른 그림: {0}", t(variant.title))} title={t(variant.title)} loading="lazy" className="h-7 w-7 rounded-md object-cover" />
            ))}
            {card.variants.length > 0 && <span className="text-[10px] text-[var(--muted)]">{t("같은 구도 +{0}", card.variants.length)}</span>}
            {card.tags.length > 0 && <span className="ml-auto truncate text-[10px] text-[var(--muted)]">{card.tags.map((tag) => `#${t(tag)}`).join(" ")}</span>}
          </div>
        )}
      </div>
    </li>
  );
}
