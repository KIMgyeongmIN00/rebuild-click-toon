import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FeedDetailPage } from "@/components/home/feed-detail-page";
import { feedSlugExists } from "@/lib/server/feed";
import { EXAMPLE_PICTURES } from "@/lib/home/example-feed";

// 공유 링크로 열리는 결과물 · 자세 상세. 2차 창작 그림과 프롬프트의 저작권 문제를
// 피하려고 검색엔진에는 노출하지 않는다(sitemap에도 넣지 않는다).
export const metadata: Metadata = {
  title: "결과물 상세",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export default async function FeedItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // A private, deleted or made-up link is a real 404, not an empty 200 page.
  if (!(await feedSlugExists(id, EXAMPLE_PICTURES.map((picture) => picture.id)))) notFound();
  return <FeedDetailPage slug={id} />;
}
