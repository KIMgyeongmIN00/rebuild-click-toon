"use client";

import { useT } from "@/lib/i18n/client";
import { TONE_IDS, TONES, PAINT_STYLES, stylesOfTone, type CurrentStyle, type PaintStyle } from "@/lib/pose/paint-styles";
import Link from "next/link";
import { Plus } from "lucide-react";
import type { DrawingStyle } from "@/lib/drawing-styles";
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
  const t = useT();
  if (!src) return <span className={`${className} flex items-center justify-center bg-[var(--surface-2)] text-[10px] text-[var(--muted)]`}>{t("예시 준비 중")}</span>;
  // eslint-disable-next-line @next/next/no-img-element -- static sample image
  return <img src={src} alt="" loading="lazy" className={`${className} object-cover object-top`} />;
}

/** 내 그림체 beside the built-in ones; absent while the list is not known or not available. */
export type OwnStyles = { items: DrawingStyle[]; selected: string | null };

/**
 * 그림 설정 01 · 02 (image-style-request): pick the coloring type, then one
 * expression within it. Choosing a type selects its first expression, and keeps 내 그림체 if one is chosen.
 */
export function StylePicker({ value, own, onChange, disabled }: { value: CurrentStyle; own?: OwnStyles; onChange: (style: CurrentStyle, drawingStyleId: string | null) => void; disabled?: boolean }) {
  const t = useT();
  const mine = own?.selected ?? null;
  const tone = PAINT_STYLES[value].tone;
  return (
    <div className="divide-y divide-[var(--foreground)]/15">
      <div className="space-y-1 pb-3">
        <p className="text-xs font-semibold">{t("01. 색칠 방식")}</p>
        <p className="text-[11px] text-[var(--muted)]">{t("선만 그릴지, 흑백인지, 색까지 칠할지 골라요")}</p>
        <div role="radiogroup" aria-label={t("색칠 방식")} className="grid grid-cols-3 gap-1">
          {TONE_IDS.map((id) => (
            <ChoiceButton look="card" selected={tone === id} key={id} type="button" role="radio" aria-checked={tone === id} disabled={disabled}
              onClick={() => { if (tone !== id) onChange(TONES[id].defaultStyle, mine); }}
              className="flex flex-col overflow-hidden text-left">
              <Thumb src={TONES[id].sample} className="aspect-square w-full bg-[var(--surface)]" />
              <span className={`px-2 py-1 text-[11px] ${tone === id ? "font-semibold text-[var(--accent)]" : ""}`}>{t(TONES[id].label)}</span>
            </ChoiceButton>
          ))}
        </div>
      </div>
      <div className="@container space-y-1 pt-3">
        <p className="text-xs font-semibold">{t("02. 그림체")}</p>
        <p className="text-[11px] text-[var(--muted)]">{t("선 굵기와 칠하는 느낌이 달라져요")}</p>
        <div role="radiogroup" aria-label={t("그림체")} className="grid grid-cols-3 gap-2 @md:grid-cols-4">
          {stylesOfTone(tone).map((id) => { const on = !mine && value === id; return (
            <ChoiceButton look="card" selected={on} key={id} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onChange(id, null)}
              className="flex flex-col overflow-hidden text-left">
              <Thumb src={PAINT_STYLES[id].thumb} className="aspect-[3/4] w-full bg-[var(--surface)]" />
              <span className=" px-2 pb-2 pt-1">
                <span className={`block text-[11px] leading-tight ${on ? "font-semibold text-[var(--accent)]" : "font-medium"}`}>{t(PAINT_STYLES[id].label)}</span>
                <span className="line-clamp-2 block text-[10px] leading-snug text-[var(--muted)]">{t(PAINT_STYLES[id].hint)}</span>
              </span>
            </ChoiceButton>
          ); })}
          {own?.items.map((item) => (
            <ChoiceButton look="card" selected={mine === item.id} key={item.id} type="button" role="radio" aria-checked={mine === item.id} disabled={disabled} onClick={() => onChange(value, item.id)}
              className="flex flex-col overflow-hidden text-left">
              <Thumb src={item.images[0]?.url ?? null} className="aspect-[3/4] w-full bg-[var(--surface)]" />
              <span className="w-full px-2 pb-2 pt-1">
                <span className={`block truncate text-[11px] leading-tight ${mine === item.id ? "font-semibold text-[var(--accent)]" : "font-medium"}`}>{item.name}</span>
                <span className="block text-[10px] leading-snug text-[var(--muted)]">{t("내 그림체")}</span>
              </span>
            </ChoiceButton>
          ))}
        </div>
        {own && (
          <Link href="/my-styles" className="mt-2 flex min-h-10 items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--border)] text-xs text-[var(--muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]">
            <Plus size={14} aria-hidden="true" /> {own.items.length ? t("내 그림체 관리") : t("내 그림체 추가")}
          </Link>
        )}
      </div>
    </div>
  );
}
