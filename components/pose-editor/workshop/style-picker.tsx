"use client";

import { TONE_IDS, TONES, PAINT_STYLES, stylesOfTone, type CurrentStyle, type PaintStyle } from "@/lib/pose/paint-styles";

const LEGACY_SAMPLES: Partial<Record<PaintStyle, string>> = {
  reference: "/examples/ria.jpg",
  romance_fantasy: "/styles/romance_fantasy.jpg",
  modern_webtoon: "/styles/modern_webtoon.jpg",
  line_sketch: "/styles/line_sketch.jpg",
  mono_tone: "/styles/mono_tone.jpg",
  watercolor: "/styles/watercolor.jpg",
  anime_cut: "/styles/anime_cut.jpg",
};

/** Sample picture for any style, including the first-generation ones; null when there is none. */
export const styleSample = (style: PaintStyle): string | null => PAINT_STYLES[style].thumb ?? LEGACY_SAMPLES[style] ?? null;

function Thumb({ src, className }: { src: string | null; className: string }) {
  if (!src) return <span className={`${className} flex items-center justify-center bg-[var(--surface-2)] text-[10px] text-[var(--muted)]`}>예시 준비 중</span>;
  // eslint-disable-next-line @next/next/no-img-element -- static sample image
  return <img src={src} alt="" loading="lazy" className={`${className} object-cover object-top`} />;
}

/**
 * 이미지 생성 설정 01 · 02 (image-style-request): pick the coloring type, then one
 * expression within it. Choosing a type selects its first expression.
 */
export function StylePicker({ value, onChange, disabled }: { value: CurrentStyle; onChange: (style: CurrentStyle) => void; disabled?: boolean }) {
  const tone = PAINT_STYLES[value].tone;
  return (
    <div className="divide-y divide-[var(--foreground)]/15">
      <div className="space-y-1.5 pb-3">
        <p className="text-xs font-semibold">01. 채색 유형</p>
        <div role="radiogroup" aria-label="채색 유형" className="grid grid-cols-3 gap-1.5">
          {TONE_IDS.map((id) => (
            <button key={id} type="button" role="radio" aria-checked={tone === id} disabled={disabled}
              onClick={() => { if (tone !== id) onChange(TONES[id].defaultStyle); }}
              className={`flex flex-col overflow-hidden rounded-lg border text-left transition disabled:opacity-50 ${tone === id ? "border-[var(--accent)] bg-[var(--accent)]/10 ring-1 ring-[var(--accent)]" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>
              <Thumb src={TONES[id].sample} className="aspect-square w-full bg-white" />
              <span className={`px-2 py-1 text-[11px] ${tone === id ? "font-semibold text-[var(--accent)]" : ""}`}>{TONES[id].label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5 pt-3">
        <p className="text-xs font-semibold">02. 표현 방식</p>
        <div role="radiogroup" aria-label="표현 방식" className="grid grid-cols-3 gap-2">
          {stylesOfTone(tone).map((id) => (
            <button key={id} type="button" role="radio" aria-checked={value === id} disabled={disabled} onClick={() => onChange(id)}
              className={`flex flex-col overflow-hidden rounded-xl border text-left transition disabled:opacity-50 ${value === id ? "border-[var(--accent)] bg-[var(--accent)]/10 ring-2 ring-[var(--accent)]" : "border-[var(--border)] hover:border-[var(--accent)]/50 hover:bg-[var(--surface-2)]"}`}>
              <Thumb src={PAINT_STYLES[id].thumb} className="aspect-[3/4] w-full bg-white" />
              <span className="space-y-0.5 px-1.5 pb-1.5 pt-1">
                <span className={`block text-[11px] leading-tight ${value === id ? "font-semibold text-[var(--accent)]" : "font-medium"}`}>{PAINT_STYLES[id].label}</span>
                <span className="line-clamp-2 block text-[10px] leading-snug text-[var(--muted)]">{PAINT_STYLES[id].hint}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
