"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ImagePlus, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { PopularPoses } from "@/components/home/popular-poses";
import { CompositionFeed } from "@/components/home/composition-feed";

const FORMATS = [
  { id: "cut", label: "한 컷", ready: true },
  { id: "webtoon", label: "웹툰", ready: false },
  { id: "shortform", label: "숏폼", ready: false },
  { id: "anime", label: "애니", ready: false },
  { id: "film", label: "영화 콘티", ready: false },
] as const;
/** Scenes people often look for; a tag fills the box and narrows the feed. */
const POPULAR_TAGS = ["마주 보고 대화", "악수", "포옹", "액션", "앉아서", "달리기", "손 흔들기"];
const NOTIFY_KEY = "clicktoon:format-notify";

/**
 * Home (S01): public. Search and start boxes, popular poses (H4) and the
 * composition feed (H5). Every card opens the workroom with that composition.
 */
export function HomeView({ faq }: { faq?: React.ReactNode }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();

  return (
    <main className="mx-auto w-full max-w-6xl space-y-10 px-4 py-8 sm:px-6 sm:py-10">
      <div className="grid items-start gap-5 rounded-3xl bg-[var(--surface)] p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-8">
        <section aria-labelledby="home-title" className="space-y-5 lg:py-4">
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]"><Sparkles size={14} aria-hidden="true" /> 내 캐릭터로 만드는 한 장면</p>
            <h1 id="home-title" className="text-2xl font-bold leading-snug tracking-tight sm:text-3xl">그림을 못 그려도,<br />원하는 자세 그대로 한 장면</h1>
            <p className="text-sm text-[var(--muted)]">자세를 고르거나 사진에서 구도를 가져와 3D로 잡고, 내 캐릭터로 그려 보세요.</p>
          </div>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="만들 형식">
            {FORMATS.map((format) => (
              <button key={format.id} type="button" role="tab" aria-selected={format.ready}
                onClick={() => {
                  if (format.ready) return;
                  try { window.localStorage.setItem(NOTIFY_KEY, JSON.stringify([...new Set([...JSON.parse(window.localStorage.getItem(NOTIFY_KEY) ?? "[]"), format.id])])); } catch { /* kept for this visit only */ }
                  toast.success(`${format.label}이 열리면 알려 드릴게요.`);
                }}
                className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs ${format.ready ? "bg-[var(--foreground)] font-medium text-[var(--background)]" : "bg-[var(--background)] text-[var(--muted)] hover:text-[var(--foreground)]"}`}>
                {format.label}{!format.ready && <span className="rounded-full bg-[var(--surface-2)] px-1.5 text-[10px]">곧</span>}
              </button>
            ))}
          </div>
          <form role="search" onSubmit={(event) => event.preventDefault()} className="flex flex-col gap-2 sm:flex-row">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 focus-within:border-[var(--accent)]">
              <Search size={16} className="shrink-0 text-[var(--muted)]" aria-hidden="true" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="만들고 싶은 장면 (예: 우산을 같이 쓴 두 사람)" aria-label="만들고 싶은 장면"
                className="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none placeholder:text-[var(--muted)]" />
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => document.getElementById("feed-title")?.scrollIntoView({ behavior: "smooth" })}
                className="flex-1 whitespace-nowrap rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-xs font-medium transition hover:border-[var(--accent)]">비슷한 구도 찾기</button>
              <button type="button" onClick={() => router.push(needle ? `/workshop?prompt=${encodeURIComponent(query.trim())}` : "/workshop")}
                className="flex-1 whitespace-nowrap rounded-xl bg-[var(--accent)] px-3 py-2.5 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90">이 장면 만들기</button>
            </div>
          </form>
          <div className="flex flex-wrap items-center gap-1.5" aria-label="자주 찾는 장면">
            <span className="text-[11px] text-[var(--muted)]">자주 찾는 장면</span>
            {POPULAR_TAGS.map((tag) => (
              <button key={tag} type="button" onClick={() => setQuery(tag)}
                className={`rounded-full px-2.5 py-1 text-[11px] transition ${query === tag ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--background)] text-[var(--muted)] hover:text-[var(--foreground)]"}`}>#{tag}</button>
            ))}
            <Link href="/workshop?photo=1" className="flex items-center gap-1 rounded-full border border-[var(--accent)]/40 px-2.5 py-1 text-[11px] font-medium text-[var(--accent)] transition hover:bg-[var(--accent)]/10">
              <ImagePlus size={12} aria-hidden="true" /> 사진에서 구도 가져오기
            </Link>
          </div>
        </section>
        <PopularPoses />
      </div>

      <CompositionFeed query={query} />
      {faq}
    </main>
  );
}
