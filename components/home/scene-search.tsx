"use client";

// [현재 미사용 · 추후 사용] 2026-12-26 홈 화면을 피드만 남기도록 바꾸면서 화면에서 뺐다.
// 다시 쓰려면 홈에서 검색어 상태를 두고 여기의 onSearch와 CompositionFeed의 query에 연결한다.

import { useState } from "react";
import { Search, X } from "lucide-react";

/** Scenes people often look for; a tag fills the box and narrows the feed, a second press clears it. */
const POPULAR_TAGS = ["마주 보고 대화", "악수", "포옹", "액션", "앉아서", "달리기", "손 흔들기"];

/** The home search box and popular tags. `query` is the applied search; `onSearch("")` clears it. */
export function SceneSearch({ query, onSearch }: { query: string; onSearch: (query: string) => void }) {
  const [input, setInput] = useState(query);

  function search(value: string) {
    setInput(value);
    onSearch(value.trim());
    if (value.trim()) requestAnimationFrame(() => document.getElementById("feed")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <div className="space-y-5">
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
    </div>
  );
}
