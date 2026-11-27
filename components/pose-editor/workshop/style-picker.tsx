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
  if (!src) return <span className={`${className} flex items-center justify-center bg-[var(--surface-2)] text-[9px] text-[var(--muted)]`}>예시</span>;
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
    <div className="space-y-3">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold">01. 채색 유형</p>
        <div role="radiogroup" aria-label="채색 유형" className="grid grid-cols-3 gap-1.5">
          {TONE_IDS.map((id) => (
            <button key={id} type="button" role="radio" aria-checked={tone === id} disabled={disabled}
              onClick={() => { if (tone !== id) onChange(TONES[id].defaultStyle); }}
              className={`flex flex-col overflow-hidden rounded-lg border text-left transition disabled:opacity-50 ${tone === id ? "border-[var(--accent)] bg-[var(--accent)]/10 ring-1 ring-[var(--accent)]" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>
              <Thumb src={TONES[id].sample} className="aspect-[4/3] w-full bg-white" />
              <span className={`px-2 py-1 text-[11px] ${tone === id ? "font-semibold text-[var(--accent)]" : ""}`}>{TONES[id].label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-semibold">02. 표현 방식</p>
        <div role="radiogroup" aria-label="표현 방식" className="grid grid-cols-2 gap-1.5">
          {stylesOfTone(tone).map((id) => (
            <button key={id} type="button" role="radio" aria-checked={value === id} disabled={disabled} title={PAINT_STYLES[id].hint} onClick={() => onChange(id)}
              className={`flex items-center gap-2 rounded-lg border p-1 text-left transition disabled:opacity-50 ${value === id ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>
              <Thumb src={PAINT_STYLES[id].thumb} className="h-9 w-9 shrink-0 rounded-md bg-white" />
              <span className="min-w-0">
                <span className={`block truncate text-[11px] ${value === id ? "font-semibold text-[var(--accent)]" : ""}`}>{PAINT_STYLES[id].label}</span>
                <span className="block truncate text-[10px] text-[var(--muted)]">{PAINT_STYLES[id].hint}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
