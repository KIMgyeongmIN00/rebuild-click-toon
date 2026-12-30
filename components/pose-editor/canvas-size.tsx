"use client";
import { useT } from "@/lib/i18n/client";
import { CANVAS_SIZES, CanvasAspect } from "@/types/pose";
import { ChoiceButton } from "@/components/ui/choice-button";

export function CanvasSizeSelector({
  value,
  onChange,
}: {
  value: CanvasAspect;
  onChange: (next: CanvasAspect) => void;
}) {
  const t = useT();
  const entries = Object.entries(CANVAS_SIZES) as [
    CanvasAspect,
    (typeof CANVAS_SIZES)[CanvasAspect],
  ][];

  return (
    <div className="space-y-2">
      <div className="text-[10px] uppercase text-[var(--muted)]">
        {t("캔버스 크기 (출력 비율)")}
      </div>
      <div className="grid grid-cols-5 gap-1">
        {entries.map(([aspect, dim]) => {
          const active = value === aspect;
          // mini aspect preview box
          const isPortrait = dim.h >= dim.w;
          const boxW = isPortrait ? (dim.w / dim.h) * 26 : 26;
          const boxH = isPortrait ? 26 : (dim.h / dim.w) * 26;
          return (
            <ChoiceButton look="cell" selected={active}
              key={aspect}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(aspect)}
              title={`${t(dim.label)} · ${dim.w}×${dim.h}`}
              className="flex-col px-1"
            >
              <span className="flex h-7 w-7 items-center justify-center">
                <span
                  className={
                    active
                      ? "bg-[var(--accent)]"
                      : "bg-[var(--muted)]"
                  }
                  style={{ width: boxW, height: boxH, borderRadius: 2 }}
                />
              </span>
              <span className="text-[10px] tabular-nums">{aspect}</span>
            </ChoiceButton>
          );
        })}
      </div>
    </div>
  );
}
