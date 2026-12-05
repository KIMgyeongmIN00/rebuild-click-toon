"use client";

import { useState } from "react";
import { Search, Sparkles, X } from "lucide-react";
import { PopularPoses } from "@/components/home/popular-poses";
import { CompositionFeed } from "@/components/home/composition-feed";

/** Scenes people often look for; a tag fills the box and narrows the feed, a second press clears it. */
const POPULAR_TAGS = ["마주 보고 대화", "악수", "포옹", "액션", "앉아서", "달리기", "손 흔들기"];

/**
 * Home (S01, 11-26 plan A): the search box, popular tags, popular poses (H4)
 * and the feed (H5). Searching (Enter or the icon) narrows only the feed and
 * scrolls to it; the popular chart always shows the server's ranking.
 * Importing from a photo lives in the workshop only.
 */
export function HomeView({ faq }: { faq?: React.ReactNode }) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");

  function search(value: string) {
    setInput(value);
    setQuery(value.trim());
    if (value.trim()) requestAnimationFrame(() => document.getElementById("feed")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-10 px-4 py-8 sm:px-6 sm:py-10">
      <div className="grid items-start gap-5 rounded-3xl bg-[var(--surface)] p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-8">
        <section aria-labelledby="home-title" className="space-y-5 lg:py-4">
          <div className="space-y-2">
            <p className="flex items-center gap-1 text-xs font-semibold text-[var(--accent)]"><Sparkles size={14} aria-hidden="true" /> 내 캐릭터로 만드는 한 장면</p>
            <h1 id="home-title" className="text-2xl font-bold leading-snug tracking-tight sm:text-3xl">그림을 못 그려도,<br />원하는 자세 그대로 한 장면</h1>
            <p className="text-sm text-[var(--muted)]">자세를 고르거나 사진에서 구도를 가져와 3D로 잡고, 내 캐릭터로 그려 보세요.</p>
          </div>
          <form role="search" onSubmit={(event) => { event.preventDefault(); search(input); }}
            className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--background)] pl-3 pr-1 focus-within:border-[var(--accent)]">
            <input value={input} onChange={(event) => setInput(event.target.value)} placeholder="만들고 싶은 장면 (예: 우산을 같이 쓴 두 사람)" aria-label="만들고 싶은 장면"
              className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none placeholder:text-[var(--muted)]" />
            {input && (
              <button type="button" onClick={() => search("")} aria-label="검색어 지우기" className="rounded-md p-2 text-[var(--muted)] hover:text-[var(--foreground)]"><X size={16} aria-hidden="true" /></button>
            )}
            <button type="submit" aria-label="찾기" className="rounded-lg p-2 text-[var(--accent)] transition hover:bg-[var(--accent)]/10"><Search size={18} aria-hidden="true" /></button>
          </form>
          <div className="flex flex-wrap items-center gap-1" aria-label="자주 찾는 장면">
            <span className="text-[11px] text-[var(--muted)]">자주 찾는 장면</span>
            {POPULAR_TAGS.map((tag) => (
              <button key={tag} type="button" aria-pressed={query === tag} onClick={() => search(query === tag ? "" : tag)}
                className={`rounded-full px-3 py-1 text-[11px] transition ${query === tag ? "bg-[var(--accent)]/15 font-medium text-[var(--accent)]" : "bg-[var(--background)] text-[var(--muted)] hover:text-[var(--foreground)]"}`}>#{tag}</button>
            ))}
          </div>
        </section>
        <PopularPoses />
      </div>

      <CompositionFeed query={query} />
      {faq}
    </main>
  );
}
