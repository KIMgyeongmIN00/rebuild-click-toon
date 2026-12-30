import { Suspense } from "react";
import { CompositionFeed, FeedPlaceholder } from "@/components/home/composition-feed";
import { feedViewPath, type FeedView } from "@/lib/feed/pagination";
import { homeFeed, type HomeFeed } from "@/lib/server/home-feed";

/** Most visits get the cards in the first HTML. A slower database gets skeletons first and the cards after. */
const INLINE_WAIT_MS = 500;

async function LateFeed({ feed, view }: { feed: Promise<HomeFeed | null>; view: FeedView }) {
  return <CompositionFeed first={await feed} view={view} />;
}

/**
 * Home (S01): the feed (H5). The page opens on the feed itself.
 * Cards streamed after skeletons show their pictures about a second later on a phone than cards in the
 * first HTML, so streaming is only for a slow answer (docs/rebuild/features/feed/2026-12-27-home-feed-ssr.md).
 * [현재 미사용 · 추후 사용] 인기 순위(popular-poses.tsx)와 장면 검색(scene-search.tsx)은
 * 2026-12-26에 화면에서만 뺐다. 컴포넌트와 순위 API는 남아 있다.
 */
export async function HomeView({ view }: { view: FeedView }) {
  const feed = homeFeed(view);
  const first = await Promise.race([feed, new Promise<undefined>((resolve) => setTimeout(resolve, INLINE_WAIT_MS))]);
  return (
    <main className="mx-auto w-full max-w-6xl space-y-10 px-4 py-6 sm:px-6 sm:py-8">
      {first !== undefined ? <CompositionFeed key={feedViewPath(view)} first={first} view={view} />
        : <Suspense fallback={<FeedPlaceholder view={view} />}><LateFeed feed={feed} view={view} /></Suspense>}
    </main>
  );
}
