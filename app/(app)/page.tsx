"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, ImagePlus, Search, Sparkles, Wand2 } from "lucide-react";
import { PoseSilhouette } from "@/components/pose-editor/workshop/pose-silhouette";
import { ULTIMATE_DUO_PRESETS } from "@/components/pose-editor/ultimate-duo-presets";
import { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } from "@/lib/pose/ultimate-rig-presets";
import { compositionHref, FEATURED_DUO_IDS, RECOMMENDED_POSE_IDS } from "@/lib/pose/home-compositions";

const FORMATS = [
  { id: "cut", label: "한 컷", ready: true },
  { id: "storyboard", label: "웹툰 콘티", ready: false },
  { id: "shortform", label: "숏폼", ready: false },
  { id: "anime", label: "애니", ready: false },
  { id: "game", label: "게임", ready: false },
] as const;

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
  const feed = useMemo(() => needle ? FEATURED.filter((item) => [item.label, item.hint, item.group].some((text) => text.toLowerCase().includes(needle))) : FEATURED, [needle]);

  return (
    <main className="mx-auto w-full max-w-6xl space-y-10 px-4 py-8 sm:px-6 sm:py-10">
      <section className="space-y-5 rounded-3xl bg-[var(--surface)] px-5 py-8 sm:px-10 sm:py-12">
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]"><Sparkles size={14} aria-hidden="true" /> 내 캐릭터로 만드는 한 장면</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">어떤 장면을 만들까요?</h1>
          <p className="text-sm text-[var(--muted)]">자세를 고르거나 사진에서 구도를 가져와 3D로 잡고, 내 캐릭터로 그려 보세요.</p>
        </div>
        <form role="search" onSubmit={(event) => { event.preventDefault(); router.push(needle ? `/workshop?q=${encodeURIComponent(query.trim())}` : "/workshop"); }}
          className="flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--background)] px-4 py-3 focus-within:border-[var(--accent)]">
          <Search size={18} className="shrink-0 text-[var(--muted)]" aria-hidden="true" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="자세나 구도 검색 (예: 앉기, 악수, 액션)" aria-label="자세나 구도 검색"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--muted)]" />
          <button type="submit" className="shrink-0 rounded-xl bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)]">찾기</button>
        </form>
        <div className="grid gap-2 sm:grid-cols-2">
          <Link href="/workshop" className="group flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-4 transition hover:border-[var(--accent)]">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)]/10 text-[var(--accent)]"><Wand2 size={20} aria-hidden="true" /></span>
            <span className="flex-1"><span className="block text-sm font-semibold">직접 만들기</span><span className="block text-xs text-[var(--muted)]">빈 장면에서 관절을 움직여 시작해요</span></span>
            <ArrowRight size={16} className="text-[var(--muted)] transition group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>
          <Link href="/workshop?photo=1" className="group flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-4 transition hover:border-[var(--accent)]">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)]/10 text-[var(--accent)]"><ImagePlus size={20} aria-hidden="true" /></span>
            <span className="flex-1"><span className="block text-sm font-semibold">사진에서 구도 가져오기</span><span className="block text-xs text-[var(--muted)]">따라 하고 싶은 사진의 자세를 옮겨요</span></span>
            <ArrowRight size={16} className="text-[var(--muted)] transition group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>
        </div>
        <div className="flex flex-wrap gap-1.5" aria-label="만들 형식">
          {FORMATS.map((format) => (
            <span key={format.id} aria-disabled={!format.ready}
              className={`rounded-full px-3 py-1 text-xs ${format.ready ? "bg-[var(--accent)] font-medium text-[var(--accent-fg)]" : "bg-[var(--surface-2)] text-[var(--muted)]"}`}>
              {format.label}{!format.ready && " · 준비 중"}
            </span>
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
