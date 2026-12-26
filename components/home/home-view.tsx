import { CompositionFeed } from "@/components/home/composition-feed";

/**
 * Home (S01): the feed (H5), then the FAQ. The page opens on the feed itself.
 * [현재 미사용 · 추후 사용] 인기 순위(popular-poses.tsx)와 장면 검색(scene-search.tsx)은
 * 2026-12-26에 화면에서만 뺐다. 컴포넌트와 순위 API는 남아 있다.
 */
export function HomeView({ faq }: { faq?: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-6xl space-y-10 px-4 py-6 sm:px-6 sm:py-8">
      <CompositionFeed />
      {faq}
    </main>
  );
}
