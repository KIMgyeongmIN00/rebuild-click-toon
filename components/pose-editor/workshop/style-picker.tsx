"use client";

import { PAINT_STYLE_IDS, PAINT_STYLES, type PaintStyle } from "@/lib/pose/paint-styles";

/** Drawing styles in a 4-column grid, the character's own style first. */
export function StylePicker({ value, onChange, disabled }: { value: PaintStyle | null; onChange: (style: PaintStyle) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="그림 스타일" className="grid grid-cols-4 gap-1">
      {PAINT_STYLE_IDS.map((id) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} disabled={disabled} title={PAINT_STYLES[id].hint} onClick={() => onChange(id)}
          className={`rounded-lg px-1 py-1.5 text-[11px] transition disabled:opacity-50 ${value === id ? "bg-[var(--accent)] font-medium text-[var(--accent-fg)]" : "bg-[var(--surface-2)] text-[var(--foreground)] hover:bg-[var(--accent)]/15"}`}>
          {PAINT_STYLES[id].label}
        </button>
      ))}
    </div>
  );
}
