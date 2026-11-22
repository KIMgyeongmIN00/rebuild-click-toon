"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ClickRunner } from "./click-runner";

function useElapsedSeconds() {
  const started = useRef(0);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    started.current = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - started.current) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return seconds;
}

/**
 * Full-screen wait screen for long AI work, with the ClickToon cursor game
 * to play meanwhile. It sits above everything,
 * including the photo popups, so nothing in the editor can be changed until
 * the work ends. It is modal, which also turns off the editor's shortcuts.
 */
export function BusyOverlay({ title, detail, expected, actions }: {
  title: string;
  /** Current stage, e.g. "대기열에서 순서를 기다리고 있어요". */
  detail?: string;
  /** How long it usually takes, e.g. "보통 1~2분". */
  expected: string;
  actions?: ReactNode;
}) {
  const seconds = useElapsedSeconds();
  const panel = useRef<HTMLDivElement>(null);
  // Keep focus inside, so Tab cannot reach the editor underneath.
  useEffect(() => { panel.current?.focus(); }, []);
  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(16,16,20,0.62)] p-4 backdrop-blur-[2px]">
      <div ref={panel} tabIndex={-1} role="alertdialog" aria-modal="true" aria-busy="true" aria-labelledby="busy-title" aria-describedby="busy-detail"
        onKeyDown={(event) => { if (event.key === "Tab") event.preventDefault(); }}
        className="flex w-full max-w-md flex-col items-center gap-4 rounded-3xl bg-[var(--background)] px-6 py-8 text-center shadow-2xl outline-none">
        <div className="space-y-1">
          <h2 id="busy-title" className="text-base font-semibold">{title}</h2>
          <p id="busy-detail" className="text-xs text-[var(--muted)]">{detail ? `${detail} · ` : ""}{expected} · <span className="tabular-nums">{elapsed}</span></p>
        </div>
        <ClickRunner />
        <p className="text-[11px] text-[var(--muted)]">끝날 때까지 장면을 편집할 수 없어요. 창을 닫지 말고 잠시만 기다려 주세요.</p>
        {actions && <div className="flex flex-wrap justify-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
