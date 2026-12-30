"use client";

// [현재 미사용 · 추후 사용] 2026-12-26 홈 화면을 피드만 남기도록 바꾸면서 화면에서 뺐다.
// 다시 쓰려면 홈에서 검색어 상태를 두고 여기의 onSearch와 CompositionFeed의 query에 연결한다.

import { useT } from "@/lib/i18n/client";
import { useState } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";

/** Scenes people often look for; a tag fills the box and narrows the feed, a second press clears it. */
const POPULAR_TAGS = ["마주 보고 대화", "악수", "포옹", "액션", "앉아서", "달리기", "손 흔들기"];

/** The home search box and popular tags. `query` is the applied search; `onSearch("")` clears it. */
export function SceneSearch({ query, onSearch }: { query: string; onSearch: (query: string) => void }) {
  const t = useT();
  const [input, setInput] = useState(query);

  function search(value: string) {
    setInput(value);
    onSearch(value.trim());
    if (value.trim()) requestAnimationFrame(() => document.getElementById("feed")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <div className="space-y-5">
      <form role="search" onSubmit={(event) => { event.preventDefault(); search(input); }}
        className="flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] pl-3 pr-1 focus-within:border-[var(--accent)]">
        <input value={input} onChange={(event) => setInput(event.target.value)} placeholder={t("만들고 싶은 장면 (예: 우산을 같이 쓴 두 사람)")} aria-label={t("만들고 싶은 장면")}
          className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none placeholder:text-[var(--muted)]" />
        {input && (
          <Button variant="ghost" size="icon" type="button" onClick={() => search("")} aria-label={t("검색어 지우기")} className="text-[var(--muted)]"><X size={16} aria-hidden="true" /></Button>
        )}
        <Button variant="ghost" size="icon" type="submit" aria-label={t("찾기")} className="text-[var(--accent)]"><Search size={18} aria-hidden="true" /></Button>
      </form>
      <div className="flex flex-wrap items-center gap-2" aria-label={t("자주 찾는 장면")}>
        <span className="text-[11px] text-[var(--muted)]">{t("자주 찾는 장면")}</span>
        {POPULAR_TAGS.map((tag) => (
          <ChoiceButton look="chip" selected={query === tag} key={tag} type="button" aria-pressed={query === tag} onClick={() => search(query === tag ? "" : tag)}
            >#{t(tag)}</ChoiceButton>
        ))}
      </div>
    </div>
  );
}
