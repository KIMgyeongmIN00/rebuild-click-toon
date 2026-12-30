"use client";
import { useT } from "@/lib/i18n/client";
import { useRef } from "react";
import { PANEL_MAX, PANEL_MIN, PANEL_STEP, clampPanelWidth } from "@/lib/pose/panel-width";

const GAP = 16;

/**
 * The line between the canvas and the panel. Its parent holds the panel. While it is dragged only the
 * panel moves, over the canvas; the page gets the width once, on release, so the 3D view is laid out once.
 */
export function PanelResizer({ width, onChange }: { width: number | null; onChange: (width: number | null) => void }) {
  const t = useT();
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; start: number; next: number } | null>(null);
  const holder = () => handle.current!.parentElement!;
  const room = () => holder().parentElement!.clientWidth - 2 * GAP - GAP;
  const settle = () => { holder().style.marginLeft = ""; holder().style.zIndex = ""; };

  function finish(keep: boolean) {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    settle();
    document.body.style.cursor = "";
    if (keep && current.next !== current.start) onChange(current.next);
  }

  return (
    <div
      ref={handle}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={t("오른쪽 패널 너비")}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={PANEL_MAX}
      aria-valuenow={width ?? undefined}
      aria-valuetext={width ? t("{0}픽셀", width) : t("기본 너비")}
      title={t("끌어서 너비 조절 · 두 번 누르면 기본 너비")}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const start = Math.round(holder().getBoundingClientRect().width);
        drag.current = { x: event.clientX, start, next: start };
        document.body.style.cursor = "col-resize";
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (!current) return;
        current.next = clampPanelWidth(current.start + current.x - event.clientX, room());
        holder().style.marginLeft = `${current.start - current.next}px`;
        holder().style.zIndex = "20";
      }}
      onPointerUp={() => finish(true)}
      onPointerCancel={() => finish(false)}
      onDoubleClick={() => onChange(null)}
      onKeyDown={(event) => {
        const step = event.key === "ArrowLeft" ? PANEL_STEP : event.key === "ArrowRight" ? -PANEL_STEP : 0;
        if (!step) return;
        event.preventDefault();
        onChange(clampPanelWidth(holder().getBoundingClientRect().width + step, room()));
      }}
      className="group absolute -left-4 top-0 z-10 hidden h-full w-4 cursor-col-resize touch-none items-center justify-center focus-visible:outline-none lg:flex"
    >
      <span aria-hidden="true" className="h-full w-0.5 rounded-full bg-transparent transition-colors group-hover:bg-[var(--accent)] group-focus-visible:bg-[var(--accent)] group-active:bg-[var(--accent)]" />
    </div>
  );
}
