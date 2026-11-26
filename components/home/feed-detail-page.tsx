"use client";

import { useRouter } from "next/navigation";
import { FeedDetailView, targetFromSlug } from "./feed-detail";

/** /feed/{id} opened directly (refresh or a shared link): the same detail window as a page. */
export function FeedDetailPage({ slug }: { slug: string }) {
  const router = useRouter();
  const target = targetFromSlug(slug);
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      {target
        ? <FeedDetailView target={target} variant="page" onClose={() => router.push("/")} />
        : <p className="rounded-2xl bg-[var(--surface)] p-8 text-center text-sm text-[var(--muted)]">볼 수 없는 그림이에요.</p>}
    </main>
  );
}
