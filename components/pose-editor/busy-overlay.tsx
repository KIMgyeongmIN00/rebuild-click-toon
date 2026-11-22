"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Silly one-liners that rotate while the user waits. */
const BRAINROT = [
  { emoji: "🦈", text: "운동화 신은 상어가 포즈를 따라 하는 중…" },
  { emoji: "🥖", text: "바게트로 관절 각도 재는 중…" },
  { emoji: "🐊", text: "날아다니는 악어가 구도를 정찰하는 중…" },
  { emoji: "☕", text: "카푸치노가 발레 한 바퀴 도는 중…" },
  { emoji: "🪵", text: "퉁퉁퉁… 나무 마네킹이 박자 맞추는 중" },
  { emoji: "🍌", text: "바나나 원숭이가 펜 선 정리하는 중…" },
  { emoji: "🧠", text: "뇌세포 세 개 풀가동 중…" },
  { emoji: "🐸", text: "개구리가 그림자 위치 고민하는 중…" },
  { emoji: "🦆", text: "오리 감독님이 컷 사인 기다리는 중…" },
  { emoji: "🍝", text: "스파게티 면으로 머리카락 그리는 중…" },
];
const ROTATE_MS = 2600;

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
 * Full-screen wait screen for long AI work. It sits above everything,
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
  const [index, setIndex] = useState(() => Math.floor(Math.random() * BRAINROT.length));
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = setInterval(() => setIndex((current) => (current + 1) % BRAINROT.length), ROTATE_MS);
    return () => clearInterval(id);
  }, []);
  // Keep focus inside, so Tab cannot reach the editor underneath.
  useEffect(() => { panel.current?.focus(); }, []);

  const line = BRAINROT[index];
  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(16,16,20,0.62)] p-4 backdrop-blur-[2px]">
      <div ref={panel} tabIndex={-1} role="alertdialog" aria-modal="true" aria-busy="true" aria-labelledby="busy-title" aria-describedby="busy-detail"
        onKeyDown={(event) => { if (event.key === "Tab") event.preventDefault(); }}
        className="flex w-full max-w-sm flex-col items-center gap-4 rounded-3xl bg-[var(--background)] px-6 py-8 text-center shadow-2xl outline-none">
        <div className="relative flex h-28 w-28 items-center justify-center">
          <span aria-hidden="true" className="absolute inset-0 animate-spin rounded-full border-4 border-[var(--surface-2)] border-t-[var(--accent)] motion-reduce:animate-none" />
          <span key={index} aria-hidden="true" className="busy-bounce text-5xl">{line.emoji}</span>
        </div>
        <div className="space-y-1">
          <h2 id="busy-title" className="text-base font-semibold">{title}</h2>
          <p id="busy-detail" className="text-xs text-[var(--muted)]">{detail ? `${detail} · ` : ""}{expected} · <span className="tabular-nums">{elapsed}</span></p>
        </div>
        <p key={`text-${index}`} aria-hidden="true" className="busy-fade min-h-[2.5rem] text-sm font-medium text-[var(--accent)]">{line.text}</p>
        <p className="text-[11px] text-[var(--muted)]">끝날 때까지 장면을 편집할 수 없어요. 창을 닫지 말고 잠시만 기다려 주세요.</p>
        {actions && <div className="flex flex-wrap justify-center gap-2">{actions}</div>}
      </div>
      <style>{`
        @keyframes busy-bounce { 0%, 100% { transform: translateY(0) rotate(-6deg); } 50% { transform: translateY(-10px) rotate(6deg); } }
        @keyframes busy-fade { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
        .busy-bounce { animation: busy-bounce 0.9s ease-in-out infinite; }
        .busy-fade { animation: busy-fade 0.35s ease-out; }
        @media (prefers-reduced-motion: reduce) { .busy-bounce, .busy-fade { animation: none; } }
      `}</style>
    </div>
  );
}
