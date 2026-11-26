"use client";

import { PAINT_STYLE_IDS, PAINT_STYLES, type PaintStyle } from "@/lib/pose/paint-styles";

/** Sample picture per style (W8). The character's own style shows a starter character as drawn. */
export const STYLE_SAMPLES: Record<PaintStyle, string> = {
  reference: "/examples/ria.jpg",
  romance_fantasy: "/styles/romance_fantasy.jpg",
  modern_webtoon: "/styles/modern_webtoon.jpg",
  line_sketch: "/styles/line_sketch.jpg",
  mono_tone: "/styles/mono_tone.jpg",
  watercolor: "/styles/watercolor.jpg",
  anime_cut: "/styles/anime_cut.jpg",
};

/** Drawing styles as sample pictures in a 4-column grid, the character's own style first. */
export function StylePicker({ value, onChange, disabled }: { value: PaintStyle | null; onChange: (style: PaintStyle) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="그림 스타일" className="grid grid-cols-4 gap-1.5">
      {PAINT_STYLE_IDS.map((id) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} disabled={disabled} title={`${PAINT_STYLES[id].label} · ${PAINT_STYLES[id].hint}`} onClick={() => onChange(id)}
          className={`group flex flex-col items-center gap-0.5 rounded-lg p-0.5 transition disabled:opacity-50 ${value === id ? "bg-[var(--accent)]/15 ring-2 ring-[var(--accent)]" : "hover:bg-[var(--surface-2)]"}`}>
          <span className="aspect-[4/3] w-full overflow-hidden rounded-md bg-[var(--surface-2)]">
            {/* eslint-disable-next-line @next/next/no-img-element -- static sample image */}
            <img src={STYLE_SAMPLES[id]} alt="" loading="lazy" className={`h-full w-full object-cover ${id === "reference" ? "object-[50%_12%]" : ""}`} />
          </span>
          <span className={`w-full truncate text-center text-[10px] ${value === id ? "font-semibold text-[var(--accent)]" : "text-[var(--muted)]"}`}>{PAINT_STYLES[id].label}</span>
        </button>
      ))}
    </div>
  );
}
