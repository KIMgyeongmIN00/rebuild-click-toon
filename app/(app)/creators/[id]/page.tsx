import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CreatorProfileView } from "@/components/profile/creator-profile-view";
import { authorOf, creatorByPublicId } from "@/lib/server/creators";

// 작가 공개 프로필(QA-10). 비로그인도 볼 수 있지만 피드 상세와 같은 이유(2차 창작 그림의
// 저작권)로 검색엔진에는 노출하지 않는다(sitemap에도 넣지 않는다).
const NO_INDEX = { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } };

// One lookup for both the metadata and the page.
const creator = cache(async (id: string) => {
  const row = await creatorByPublicId(id);
  return row ? authorOf(row) : null;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const found = await creator((await params).id);
  return { title: found ? `${found.name} 작가` : "작가", robots: NO_INDEX };
}

export default async function CreatorPage({ params }: { params: Promise<{ id: string }> }) {
  const found = await creator((await params).id);
  // An unknown or made-up id is a real 404.
  if (!found) notFound();
  return <CreatorProfileView creator={found} />;
}
