"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Bone, ChevronDown, Eye, HelpCircle, X } from "lucide-react";
import { BoneBroken } from "./bone-broken-icon";

type Props = {
  /** Undo, redo and the photo button: always shown. */
  leading: ReactNode;
  /** The result view toggle, just before the help button. */
  trailing: ReactNode;
  /** View options, the joint limit and help only make sense for a new-rig figure on screen. */
  controlsVisible: boolean;
  showPoints: boolean;
  showFingerPoints: boolean;
  ikDragging: boolean;
  limitJoints: boolean;
  onShowPointsChange: (value: boolean) => void;
  onShowFingerPointsChange: (value: boolean) => void;
  onLimitJointsChange: (value: boolean) => void;
};

// On touch screens an invisible ring widens the 36px pills to 44px targets (분석 문서 6장 9단계).
const PILL = "relative flex h-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-sm transition after:absolute after:-inset-1 after:rounded-full after:content-[''] pointer-fine:after:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]";
const PILL_IDLE = "border-white/80 bg-white/90 text-[var(--foreground)] hover:bg-white";
const PILL_OPEN = "border-[var(--accent)] bg-[var(--surface)] text-[var(--accent)]";

/** Hover/focus label under a canvas button. */
function Tip({ label, align = "center" }: { label: string; align?: "center" | "end" }) {
  return <span role="tooltip" className={`pointer-events-none absolute top-full z-20 mt-1 whitespace-nowrap rounded-md bg-[var(--foreground)] px-2 py-1 text-[11px] text-white opacity-0 shadow transition group-hover:opacity-100 group-focus-within:opacity-100 ${align === "end" ? "right-0" : "left-1/2 -translate-x-1/2"}`}>{label}</span>;
}

/**
 * The workroom's canvas toolbar (개발 전달 v1.1 §3): undo · redo · photo · 보기 menu · joint limit
 * on the left, result view and `?` help on the right. Esc closes an open menu; `?` opens help.
 * Place inside the position-relative canvas container; the overlay passes pointer events through.
 */
export function CanvasToolbar({
  leading, trailing, controlsVisible, showPoints, showFingerPoints, ikDragging, limitJoints,
  onShowPointsChange, onShowFingerPointsChange, onLimitJointsChange,
}: Props) {
  const [open, setOpen] = useState<"view" | "help" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const viewId = useId();
  const helpId = useId();
  const shown = controlsVisible ? open : null;

  // Esc closes the menu (the scene clears the joint selection on its own); `?` toggles help.
  // Typing in a field or an open dialog keeps its keys.
  useEffect(() => {
    if (!controlsVisible) return;
    const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) && (target as HTMLInputElement).type !== "checkbox");
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(null); return; }
      if (event.key !== "?" || event.metaKey || event.ctrlKey || event.altKey || typing(event.target) || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      setOpen((current) => current === "help" ? null : "help");
    };
    const onPointerDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(null); };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => { window.removeEventListener("keydown", onKeyDown); window.removeEventListener("pointerdown", onPointerDown, true); };
  }, [controlsVisible]);

  const limitLabel = limitJoints ? "관절 회전 제한 켜짐 · 누르면 꺼져요" : "관절 회전 제한 꺼짐 · 누르면 켜져요";

  return (
    <div ref={root} className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between gap-2 text-[var(--foreground)] sm:inset-x-4 sm:top-4">
      <div className="pointer-events-auto flex flex-wrap items-center gap-1 sm:gap-2">
        {leading}
        {controlsVisible && <>
          <span className="group relative inline-flex">
            <button type="button" aria-label="보기 옵션" aria-expanded={shown === "view"} aria-controls={viewId} onClick={() => setOpen(shown === "view" ? null : "view")}
              className={`${PILL} gap-1 ps-2 pe-2 sm:ps-3 ${shown === "view" ? PILL_OPEN : PILL_IDLE}`}>
              <Eye size={16} aria-hidden="true" /><span className="hidden text-xs font-semibold sm:inline">보기</span><ChevronDown size={14} aria-hidden="true" className="text-[var(--muted)]" />
            </button>
            {shown === "view" && <div id={viewId} role="group" aria-label="보기 옵션" data-own-keys="" className="absolute left-0 top-full z-20 mt-2 w-56 space-y-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs shadow-lg">
              <ViewOption label="관절 점 상시 표시" note="끄면 주요 관절 13개와 고른 부위만 보여요" checked={showPoints} onChange={onShowPointsChange} />
              <ViewOption label="손가락 점" note="끄면 손목·손가락을 고른 손만 보여요" checked={showFingerPoints} onChange={onShowFingerPointsChange} />
            </div>}
          </span>
          <span className="group relative inline-flex">
            <button type="button" aria-label="관절 회전 제한" aria-pressed={limitJoints} onClick={() => onLimitJointsChange(!limitJoints)}
              className={`${PILL} gap-1 ps-2 pe-2 sm:pe-3 ${limitJoints ? PILL_IDLE : "border-[var(--danger)]/50 bg-white/90 text-[var(--danger)] hover:bg-white"}`}>
              {limitJoints ? <Bone size={16} aria-hidden="true" /> : <BoneBroken size={16} aria-hidden="true" />}
              <span aria-hidden="true" className="hidden text-xs font-semibold sm:inline">{limitJoints ? "제한 켜짐" : "제한 꺼짐"}</span>
            </button>
            <Tip label={limitLabel} />
          </span>
        </>}
      </div>
      <div className="pointer-events-auto flex items-center gap-1 sm:gap-2">
        {trailing}
        {controlsVisible && <span className="group relative inline-flex">
          <button type="button" aria-label="조작 안내 (?)" aria-expanded={shown === "help"} aria-controls={helpId} onClick={() => setOpen(shown === "help" ? null : "help")}
            className={`${PILL} w-9 ${shown === "help" ? PILL_OPEN : PILL_IDLE}`}>
            <HelpCircle size={16} aria-hidden="true" />
          </button>
          {shown !== "help" && <Tip label="조작 안내 (?)" align="end" />}
          {shown === "help" && <section id={helpId} aria-label="포즈 조작 안내" data-own-keys="" className="absolute right-0 top-full z-20 mt-2 max-h-[min(55vh,400px)] w-[min(300px,calc(100vw-4rem))] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-xs leading-relaxed shadow-lg">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">포즈 조작 안내</h2>
              <button type="button" aria-label="안내 닫기" onClick={() => setOpen(null)} className="rounded p-1 text-[var(--muted)] hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"><X size={16} aria-hidden="true" /></button>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2">
              <dt className="font-semibold">점</dt>
              <dd className="text-[var(--muted)]">{ikDragging ? "누르면 선택돼요. 손목·발목·엉덩이 점은 끌면 화면 방향으로 옮겨져요(선택 모드 제외)." : "누르면 선택돼요. FK라 손목·발목은 링으로 돌리고, 엉덩이 점은 끌어서 옮겨요."}</dd>
              <dt className="font-semibold">모드</dt>
              <dd className="text-[var(--muted)]">캔버스 아래 버튼으로 바꿔요. <Kbd>Q</Kbd> 선택: 고르기만 · <Kbd>W</Kbd> 이동: 점 끌기, 화살표로 한 축만(다른 관절은 회전만) · <Kbd>E</Kbd> 회전: 링과 끌기</dd>
              <dt className="font-semibold">IK · FK</dt>
              <dd className="text-[var(--muted)]">버튼 줄 오른쪽 칩. IK: 손·발을 끌면 팔·다리가 따라오고 고정이 작동해요. FK: 관절마다 회전만(엉덩이는 이동)</dd>
              <dt className="font-semibold">고정</dt>
              <dd className="text-[var(--muted)]">바디맵 자물쇠나 선택 관절 카드로 손·발을 그 자리에 고정해요. 엉덩이를 끌어 내리면 고정한 발로 앉아요</dd>
              <dt className="font-semibold">회전</dt>
              <dd className="text-[var(--muted)]">회전 모드에서 선택한 관절의 링을 끌어 돌려요. <span className="text-[var(--axis-x)]">X 빨강</span> · <span className="text-[var(--axis-y)]">Y 초록</span> · <span className="text-[var(--axis-z)]">Z 파랑</span></dd>
              <dt className="font-semibold">세부조정</dt>
              <dd className="text-[var(--muted)]">마네킹 탭의 바디맵으로 관절을 고르고 각도·손 모양을 맞춰요.</dd>
              <dt className="font-semibold">시점</dt>
              <dd className="text-[var(--muted)]">빈 곳을 끌면 회전, 휠로 확대·축소, 오른쪽 버튼으로 이동해요.</dd>
              <dt className="font-semibold">선택 해제</dt>
              <dd className="text-[var(--muted)]">빈 곳을 누르거나 <Kbd>Esc</Kbd></dd>
              <dt className="font-semibold">되돌리기</dt>
              <dd className="text-[var(--muted)]"><Kbd>Ctrl</Kbd>+<Kbd>Z</Kbd> · 다시 <Kbd>Ctrl</Kbd>+<Kbd>Y</Kbd></dd>
            </dl>
            <p className="mt-3 text-[var(--muted)]">{limitJoints ? "관절이 자연스러운 범위에서 움직여요." : "관절 회전 제한이 꺼져 있어 관절이 부자연스럽게 꺾일 수 있어요."}</p>
          </section>}
        </span>}
      </div>
    </div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-[var(--border)] bg-[var(--background)] px-1 font-mono text-[11px] text-[var(--foreground)]">{children}</kbd>;
}

function ViewOption({ label, note, checked, onChange }: { label: string; note?: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="flex cursor-pointer items-start gap-2 rounded-md p-2 hover:bg-[var(--surface-2)]">
    <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--accent)]" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    <span><span className="block font-medium">{label}</span>{note && <span className="block text-[11px] text-[var(--muted)]">{note}</span>}</span>
  </label>;
}
