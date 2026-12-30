"use client";

import { TONE_IDS, TONES, PAINT_STYLES, stylesOfTone, type CurrentStyle, type PaintStyle } from "@/lib/pose/paint-styles";
import { ChoiceButton } from "@/components/ui/choice-button";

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
 * 그림 설정 01 · 02 (image-style-request): pick the coloring type, then one
 * expression within it. Choosing a type selects its first expression.
 */
export function StylePicker({ value, onChange, disabled }: { value: CurrentStyle; onChange: (style: CurrentStyle) => void; disabled?: boolean }) {
  const tone = PAINT_STYLES[value].tone;
  return (
    <div className="divide-y divide-[var(--foreground)]/15">
      <div className="space-y-1 pb-3">
        <p className="text-xs font-semibold">01. 색칠 방식</p>
        <p className="text-[11px] text-[var(--muted)]">선만 그릴지, 흑백인지, 색까지 칠할지 골라요</p>
        <div role="radiogroup" aria-label="색칠 방식" className="grid grid-cols-3 gap-1">
          {TONE_IDS.map((id) => (
            <ChoiceButton look="card" selected={tone === id} key={id} type="button" role="radio" aria-checked={tone === id} disabled={disabled}
              onClick={() => { if (tone !== id) onChange(TONES[id].defaultStyle); }}
              className="flex flex-col overflow-hidden text-left">
              <Thumb src={TONES[id].sample} className="aspect-square w-full bg-[var(--surface)]" />
              <span className={`px-2 py-1 text-[11px] ${tone === id ? "font-semibold text-[var(--accent)]" : ""}`}>{TONES[id].label}</span>
            </ChoiceButton>
          ))}
        </div>
      </div>
      <div className="@container space-y-1 pt-3">
        <p className="text-xs font-semibold">02. 그림체</p>
        <p className="text-[11px] text-[var(--muted)]">선 굵기와 칠하는 느낌이 달라져요</p>
        <div role="radiogroup" aria-label="그림체" className="grid grid-cols-3 gap-2 @md:grid-cols-4">
          {stylesOfTone(tone).map((id) => (
            <ChoiceButton look="card" selected={value === id} key={id} type="button" role="radio" aria-checked={value === id} disabled={disabled} onClick={() => onChange(id)}
              className="flex flex-col overflow-hidden text-left">
              <Thumb src={PAINT_STYLES[id].thumb} className="aspect-[3/4] w-full bg-[var(--surface)]" />
              <span className=" px-2 pb-2 pt-1">
                <span className={`block text-[11px] leading-tight ${value === id ? "font-semibold text-[var(--accent)]" : "font-medium"}`}>{PAINT_STYLES[id].label}</span>
                <span className="line-clamp-2 block text-[10px] leading-snug text-[var(--muted)]">{PAINT_STYLES[id].hint}</span>
              </span>
            </ChoiceButton>
          ))}
        </div>
      </div>
    </div>
  );
}
