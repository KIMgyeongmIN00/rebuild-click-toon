"use client";

import { useT } from "@/lib/i18n/client";
import Link from "next/link";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { PoseSilhouette } from "@/components/pose-editor/workshop/pose-silhouette";
import { creatorWorksQuery } from "@/lib/feed/creator-queries";
import { useNearEnd } from "@/lib/ui/use-near-end";
import type { CreatorWork, PublicAuthor } from "@/lib/feed/creator";
import { CreatorAvatar } from "./creator-avatar";
import { EmptyState } from "@/components/ui/empty-state";

/**
 * /creators/{id}: a creator's nickname, picture and public works (QA-10), newest first,
 * 24 at a time. Works open the shared detail page /feed/{id}. Private or deleted works
 * are not in the answer, so they disappear as soon as the author hides them.
 */
export function CreatorProfileView({ creator }: { creator: PublicAuthor }) {
  const t = useT();
  const works = useInfiniteQuery(creatorWorksQuery(creator.id));
  // The answer carries the latest nickname and picture; the page's own copy is the fallback.
  const current = works.data?.pages[0]?.creator ?? creator;
  const items = works.data?.pages.flatMap((page) => page.items) ?? [];
  const sentinel = useNearEnd<HTMLDivElement>(() => void works.fetchNextPage(), works.hasNextPage && !works.isFetchingNextPage && !works.isFetchNextPageError);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <header className="mb-8 flex items-center gap-4">
        <CreatorAvatar author={current} className="h-16 w-16 sm:h-20 sm:w-20" />
        <div className="min-w-0 space-y-1">
          <h1 className="truncate text-2xl font-bold tracking-tight">{current.name}</h1>
          <p className="text-sm text-[var(--muted)]">{t("클릭툰에서 공개한 그림과 자세예요.")}</p>
        </div>
      </header>

      <section aria-labelledby="creator-works" className="space-y-4">
        <h2 id="creator-works" className="text-lg font-semibold">{t("공개 작품")}</h2>
        {works.isPending ? (
          <ul aria-label={t("불러오는 중")} className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 8 }, (_, index) => <li key={index} className="aspect-[3/4] animate-pulse rounded-lg bg-[var(--surface-2)]" />)}
          </ul>
        ) : works.isError && !items.length ? (
          <EmptyState action={<Button variant="outline" size="sm" onClick={() => void works.refetch()}>{t("다시 불러오기")}</Button>}>{t("작품을 불러오지 못했어요.")}</EmptyState>
        ) : !items.length ? (
          <EmptyState action={<ButtonLink href="/" variant="outline" size="sm">{t("다른 작가의 결과물 보러 가기")}</ButtonLink>}>{t("아직 공개한 작품이 없어요.")}</EmptyState>
        ) : (
          <>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {items.map((work) => <WorkCard key={`${work.kind}-${work.id}`} work={work} />)}
            </ul>
            {works.isFetchingNextPage && (
              <ul aria-label={t("불러오는 중")} className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {Array.from({ length: 4 }, (_, index) => <li key={index} className="aspect-[3/4] animate-pulse rounded-lg bg-[var(--surface-2)] motion-reduce:animate-none" />)}
              </ul>
            )}
            {works.isFetchNextPageError && (
              <div role="alert" className="flex items-center justify-center gap-3 pt-2 text-sm text-[var(--muted)]">
                <span>{t("작품을 더 불러오지 못했어요.")}</span>
                <Button variant="outline" size="sm" onClick={() => void works.fetchNextPage()}>{t("다시 불러오기")}</Button>
              </div>
            )}
            {works.hasNextPage && <div ref={sentinel} aria-hidden="true" className="h-px" />}
          </>
        )}
      </section>
    </main>
  );
}

function WorkCard({ work }: { work: CreatorWork }) {
  const t = useT();
  const pose = work.kind === "pose";
  return (
    <li className={`overflow-hidden rounded-lg border bg-[var(--surface)] transition hover:border-[var(--accent)] ${pose ? "border-dashed border-[var(--border)]" : "border-[var(--border)]"}`}>
      <Link href={`/feed/${work.id}`} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50">
        <div className="relative aspect-[3/4] bg-[var(--surface-2)]">
          {work.image
            // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
            ? <img src={work.image} alt={t(work.title)} loading="lazy" decoding="async" draggable={false}
                className={`absolute inset-0 h-full w-full ${pose ? "object-contain p-3" : "object-cover object-top"}`} />
            : <span className="absolute inset-0 flex items-center justify-center"><PoseSilhouette figures={work.silhouette} className="h-3/4 w-3/4 text-[var(--accent)]/70" /></span>}
          {pose && <span className="pointer-events-none absolute left-2 top-2 rounded bg-[var(--background)]/90 px-2 py-1 text-[10px] text-[var(--muted)]">{t("자세")}</span>}
        </div>
        <div className="space-y-1 p-3">
          <p className="truncate text-sm font-semibold">{t(work.title)}</p>
          <p className="flex items-center gap-2 text-[11px] text-[var(--muted)]">
            <span>{new Date(work.createdAt).toLocaleDateString(t.tag)}</span>
            <span className="inline-flex items-center gap-1"><Heart size={12} aria-hidden="true" /><span className="sr-only">{t("좋아요")}</span>{work.likes.toLocaleString(t.tag)}</span>
          </p>
        </div>
      </Link>
    </li>
  );
}
