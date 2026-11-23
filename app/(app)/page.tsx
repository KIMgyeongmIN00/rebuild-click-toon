"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, ImagePlus, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { PoseSilhouette } from "@/components/pose-editor/workshop/pose-silhouette";
import { ULTIMATE_DUO_PRESETS } from "@/components/pose-editor/ultimate-duo-presets";
import { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } from "@/lib/pose/ultimate-rig-presets";
import { compositionHref, FEATURED_DUO_IDS, RECOMMENDED_POSE_IDS } from "@/lib/pose/home-compositions";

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

// Built once: the presets never change.
const RECOMMENDED = RECOMMENDED_POSE_IDS.flatMap((id) => {
  const preset = ULTIMATE_RIG_PRESETS.find((item) => item.id === id);
  return preset ? [{ id, label: preset.label, group: preset.group, figures: [{ pose: ultimatePoseForPreset(preset) }] }] : [];
});
const FEATURED = FEATURED_DUO_IDS.flatMap((id) => {
  const preset = ULTIMATE_DUO_PRESETS.find((item) => item.id === id);
  return preset ? [{ id, label: preset.label, hint: preset.hint, group: preset.group, figures: [preset.left, preset.right] }] : [];
});

/**
 * Home (S01): public. Search and start boxes, recommended poses and a
 * composition feed. Every card opens the workroom with that composition.
 */
export default function HomePage() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  // "비슷한 구도 찾기": any word of the box narrows the feed.
  const feed = useMemo(() => {
    const words = needle.split(/\s+/).filter((word) => word.length > 1);
    if (!words.length) return FEATURED;
    const hits = FEATURED.filter((item) => words.some((word) => [item.label, item.hint, item.group].some((text) => text.toLowerCase().includes(word))));
    return hits.length ? hits : FEATURED;
  }, [needle]);

  return (
    <main className="mx-auto w-full max-w-6xl space-y-10 px-4 py-8 sm:px-6 sm:py-10">
      <section className="space-y-5 rounded-3xl bg-[var(--surface)] px-5 py-8 sm:px-10 sm:py-12">
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]"><Sparkles size={14} aria-hidden="true" /> 내 캐릭터로 만드는 한 장면</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">어떤 장면을 만들까요?</h1>
          <p className="text-sm text-[var(--muted)]">자세를 고르거나 사진에서 구도를 가져와 3D로 잡고, 내 캐릭터로 그려 보세요.</p>
        </div>
        <form role="search" onSubmit={(event) => event.preventDefault()}
          className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-3 focus-within:border-[var(--accent)]">
          <label className="flex items-center gap-2 px-1">
            <Search size={18} className="shrink-0 text-[var(--muted)]" aria-hidden="true" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="만들고 싶은 장면을 적어 보세요 (예: 비 오는 날 우산을 같이 쓴 두 사람)" aria-label="만들고 싶은 장면"
              className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-[var(--muted)]" />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => document.getElementById("feed-title")?.scrollIntoView({ behavior: "smooth" })}
              className="rounded-xl border border-[var(--border)] px-3 py-2 text-xs font-medium transition hover:border-[var(--accent)]">비슷한 구도 찾기</button>
            <button type="button" onClick={() => router.push(needle ? `/workshop?prompt=${encodeURIComponent(query.trim())}` : "/workshop")}
              className="rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90">이 장면 만들기</button>
          </div>
        </form>
        <div className="flex flex-wrap items-center gap-1.5" aria-label="자주 찾는 장면">
          {POPULAR_TAGS.map((tag) => (
            <button key={tag} type="button" onClick={() => setQuery(tag)}
              className={`rounded-full px-3 py-1 text-xs transition ${query === tag ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--background)] text-[var(--muted)] hover:text-[var(--foreground)]"}`}>#{tag}</button>
          ))}
          <Link href="/workshop?photo=1" className="flex items-center gap-1 rounded-full border border-[var(--accent)]/40 px-3 py-1 text-xs font-medium text-[var(--accent)] transition hover:bg-[var(--accent)]/10">
            <ImagePlus size={13} aria-hidden="true" /> 사진에서 구도 가져오기
          </Link>
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="만들 형식">
          {FORMATS.map((format) => (
            <button key={format.id} type="button" role="tab" aria-selected={format.ready}
              onClick={() => {
                if (format.ready) return;
                try { window.localStorage.setItem(NOTIFY_KEY, JSON.stringify([...new Set([...JSON.parse(window.localStorage.getItem(NOTIFY_KEY) ?? "[]"), format.id])])); } catch { /* kept for this visit only */ }
                toast.success(`${format.label}이 열리면 알려 드릴게요.`);
              }}
              className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs ${format.ready ? "bg-[var(--accent)] font-medium text-[var(--accent-fg)]" : "bg-[var(--background)] text-[var(--muted)] hover:text-[var(--foreground)]"}`}>
              {format.label}{!format.ready && <span className="rounded-full bg-[var(--surface-2)] px-1.5 text-[10px]">곧</span>}
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="recommended-title" className="space-y-3">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 id="recommended-title" className="text-lg font-semibold">추천 포즈 TOP 10</h2>
            <p className="text-xs text-[var(--muted)]">많이 쓰는 기본 자세부터 골라 봤어요. 누르면 바로 작업실에서 시작해요.</p>
          </div>
          <Link href="/workshop?q=" className="shrink-0 text-xs text-[var(--accent)] hover:underline">전체 자세 보기</Link>
        </div>
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {RECOMMENDED.map((item, index) => (
            <li key={item.id}>
              <Link href={compositionHref({ preset: item.id })} className="group relative flex flex-col items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 transition hover:border-[var(--accent)] hover:shadow-md">
                <span className="absolute left-2.5 top-2 text-sm font-bold tabular-nums text-[var(--accent)]">{index + 1}</span>
                <PoseSilhouette figures={item.figures} className="h-24 w-24 text-[#403748] transition-transform group-hover:scale-105" />
                <span className="text-sm font-medium">{item.label}</span>
                <span className="text-[11px] text-[var(--muted)]">{item.group}</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="feed-title" className="space-y-3">
        <div>
          <h2 id="feed-title" className="text-lg font-semibold">구도 둘러보기</h2>
          <p className="text-xs text-[var(--muted)]">두 사람 구도로 바로 시작해 보세요. 다른 사람의 작품 공유는 준비 중이에요.</p>
        </div>
        {feed.length === 0 ? <p className="rounded-2xl bg-[var(--surface)] p-6 text-center text-sm text-[var(--muted)]">찾는 구도가 없어요. 작업실에서 전체 자세를 검색해 보세요.</p> : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {feed.map((item) => (
              <li key={item.id} className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
                <div className="flex aspect-[4/3] items-center justify-center bg-[var(--surface-2)]">
                  <PoseSilhouette figures={item.figures} className="h-4/5 w-4/5 text-[#4c7df0]" />
                </div>
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div>
                    <p className="text-sm font-semibold">{item.label}</p>
                    <p className="text-xs text-[var(--muted)]">{item.hint}</p>
                  </div>
                  <Link href={compositionHref({ duo: item.id })} className="mt-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90">
                    이 구도로 만들기 <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
