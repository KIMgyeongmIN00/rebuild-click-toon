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

/** What the wait screen turns into when the work ends; the game keeps running. */
export type BusyFinish = { tone: "done" | "failed"; title: string; message?: string; action: ReactNode };

/**
 * Full-screen wait screen for long AI work, with the ClickToon cursor game
 * to play meanwhile. It sits above everything, including the photo popups,
 * so nothing in the editor can be changed while it is open. When the work
 * ends it does not close by itself: it shows the outcome and a button, so a
 * game in progress is never cut off. It is modal, which also turns off the
 * editor's shortcuts.
 */
export function BusyOverlay({ title, detail, expected, actions, finish }: {
  title: string;
  /** Current stage, e.g. "순서를 기다리고 있어요". */
  detail?: string;
  /** How long it usually takes, e.g. "보통 1~2분". */
  expected: string;
  /** Shown while working, e.g. a cancel button. */
  actions?: ReactNode;
  finish?: BusyFinish | null;
}) {
  const seconds = useElapsedSeconds();
  const panel = useRef<HTMLDivElement>(null);
  const finishBox = useRef<HTMLDivElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);
  // Move focus to the outcome button so Enter continues.
  useEffect(() => { if (finish) finishBox.current?.querySelector<HTMLElement>("a, button")?.focus(); }, [finish]);
  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  // Tab cycles inside the panel only, so the editor underneath stays out of reach.
  function trapTab(event: React.KeyboardEvent) {
    if (event.key !== "Tab" || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
    event.preventDefault();
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    items[(index + (event.shiftKey ? -1 : 1) + items.length) % items.length].focus();
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(16,16,20,0.62)] p-4 backdrop-blur-[2px]">
      <div ref={panel} tabIndex={-1} role="alertdialog" aria-modal="true" aria-busy={!finish} aria-labelledby="busy-title" aria-describedby="busy-detail" onKeyDown={trapTab}
        className="flex w-full max-w-md flex-col items-center gap-4 rounded-3xl bg-[var(--background)] px-6 py-8 text-center shadow-2xl outline-none">
        {finish ? (
          <div className="space-y-1" role="status">
            <h2 id="busy-title" className={`text-base font-semibold ${finish.tone === "done" ? "text-[var(--accent)]" : ""}`}>{finish.title}</h2>
            <p id="busy-detail" className="text-xs text-[var(--muted)]">{finish.message ?? "게임은 계속할 수 있어요. 준비되면 아래 버튼을 눌러 주세요."}</p>
          </div>
        ) : (
          <div className="space-y-1">
            <h2 id="busy-title" className="text-base font-semibold">{title}</h2>
            <p id="busy-detail" className="text-xs text-[var(--muted)]">{detail ? `${detail} · ` : ""}{expected} · <span className="tabular-nums">{elapsed}</span></p>
          </div>
        )}
        <ClickRunner />
        {finish ? (
          <div ref={finishBox} className="flex flex-wrap justify-center gap-2">{finish.action}</div>
        ) : (
          <>
            <p className="text-[11px] text-[var(--muted)]">끝날 때까지 장면을 편집할 수 없어요. 창을 닫지 말고 잠시만 기다려 주세요.</p>
            {actions && <div className="flex flex-wrap justify-center gap-2">{actions}</div>}
          </>
        )}
      </div>
    </div>
  );
}
