"use client";

import { useT } from "@/lib/i18n/client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Bone, ChevronDown, Eye, HelpCircle, X } from "lucide-react";
import { BoneBroken } from "./bone-broken-icon";
import { Button } from "@/components/ui/button";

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

const OPEN = "border-[var(--accent)] bg-[var(--surface)] text-[var(--accent)]";

/** Hover/focus label under a canvas button. */
function Tip({ label, align = "center" }: { label: string; align?: "center" | "end" }) {
  const t = useT();
  return <span role="tooltip" className={`pointer-events-none absolute top-full z-20 mt-1 whitespace-nowrap rounded-md bg-[var(--foreground)] px-2 py-1 text-[11px] text-[var(--on-dark)] opacity-0 shadow transition group-hover:opacity-100 group-focus-within:opacity-100 ${align === "end" ? "right-0" : "left-1/2 -translate-x-1/2"}`}>{t(label)}</span>;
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
  const t = useT();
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

  const limitLabel = limitJoints ? t("사람이 꺾을 수 있는 만큼만 움직여요 · 누르면 꺼져요") : t("관절이 어디까지나 꺾여요 · 누르면 켜져요");

  return (
    <div ref={root} className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between gap-2 text-[var(--foreground)] sm:inset-x-4 sm:top-4">
      <div className="pointer-events-auto flex flex-wrap items-center gap-1 sm:gap-2">
        {leading}
        {controlsVisible && <>
          <span className="group relative inline-flex">
            <Button variant="float" type="button" aria-label={t("보기 옵션")} aria-expanded={shown === "view"} aria-controls={viewId} onClick={() => setOpen(shown === "view" ? null : "view")}
              className={`gap-1 ps-2 pe-2 sm:ps-3 ${shown === "view" ? OPEN : ""}`}>
              <Eye size={16} aria-hidden="true" /><span className="hidden text-xs font-semibold sm:inline">{t("보기")}</span><ChevronDown size={14} aria-hidden="true" className="text-[var(--muted)]" />
            </Button>
            {shown === "view" && <div id={viewId} role="group" aria-label={t("보기 옵션")} data-own-keys="" className="absolute -left-20 top-full z-20 mt-2 w-56 sm:left-0 space-y-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs shadow-lg">
              <ViewOption label={t("관절 점 상시 표시")} note={t("끄면 주요 관절 13개와 고른 부위만 보여요")} checked={showPoints} onChange={onShowPointsChange} />
              <ViewOption label={t("손가락 점")} note={t("끄면 손목·손가락을 고른 손만 보여요")} checked={showFingerPoints} onChange={onShowFingerPointsChange} />
            </div>}
          </span>
          <span className="group relative inline-flex">
            <Button variant="float" type="button" aria-label={t("자연스러운 범위")} aria-pressed={limitJoints} onClick={() => onLimitJointsChange(!limitJoints)}
              className={`gap-1 ps-2 pe-2 sm:pe-3 ${limitJoints ? "" : "border-[var(--danger)]/50 text-[var(--danger)]"}`}>
              {limitJoints ? <Bone size={16} aria-hidden="true" /> : <BoneBroken size={16} aria-hidden="true" />}
              <span aria-hidden="true" className="hidden text-xs font-semibold sm:inline">{limitJoints ? t("자연스러운 범위") : t("범위 제한 없음")}</span>
            </Button>
            <Tip label={t(limitLabel)} />
          </span>
        </>}
      </div>
      <div className="pointer-events-auto flex items-center gap-1 sm:gap-2">
        {trailing}
        {controlsVisible && <span className="group relative inline-flex">
          <Button variant="float" size="icon" type="button" aria-label={t("조작 안내 (?)")} aria-expanded={shown === "help"} aria-controls={helpId} onClick={() => setOpen(shown === "help" ? null : "help")}
            className={shown === "help" ? OPEN : ""}>
            <HelpCircle size={16} aria-hidden="true" />
          </Button>
          {shown !== "help" && <Tip label={t("조작 안내 (?)")} align="end" />}
          {shown === "help" && <section id={helpId} aria-label={t("포즈 조작 안내")} data-own-keys="" className="absolute right-0 top-full z-20 mt-2 max-h-[min(55vh,400px)] w-[min(300px,calc(100vw-4rem))] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-xs leading-relaxed shadow-lg">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">{t("포즈 조작 안내")}</h2>
              <Button variant="ghost" size="iconSm" type="button" aria-label={t("안내 닫기")} onClick={() => setOpen(null)} className="[&_svg]:size-4"><X size={16} aria-hidden="true" /></Button>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2">
              <dt className="font-semibold">{t("점")}</dt>
              <dd className="text-[var(--muted)]">{ikDragging ? t("누르면 선택돼요. 손목·발목·엉덩이 점은 끌면 화면 방향으로 옮겨져요(선택 모드 제외).") : t("누르면 선택돼요. 손발 끌기가 꺼져 있어 손목·발목은 링으로 돌리고, 엉덩이 점은 끌어서 옮겨요.")}</dd>
              <dt className="font-semibold">{t("모드")}</dt>
              <dd className="text-[var(--muted)]">{t("캔버스 아래 버튼으로 바꿔요.")} <Kbd>Q</Kbd> {t("선택: 고르기만 ·")} <Kbd>W</Kbd> {t("이동: 점 끌기, 화살표로 한 축만(다른 관절은 회전만) ·")} <Kbd>E</Kbd> {t("회전: 링과 끌기")}</dd>
              <dt className="font-semibold">{t("손발 끌기")}</dt>
              <dd className="text-[var(--muted)]">{t("켜면 손이나 발을 끌 때 팔다리가 따라오고 고정이 작동해요. 끄면 관절마다 회전만 해요(엉덩이는 이동)")}</dd>
              <dt className="font-semibold">{t("고정")}</dt>
              <dd className="text-[var(--muted)]">{t("바디맵 자물쇠나 선택 관절 카드로 손·발을 그 자리에 고정해요. 엉덩이를 끌어 내리면 고정한 발로 앉아요")}</dd>
              <dt className="font-semibold">{t("회전")}</dt>
              <dd className="text-[var(--muted)]">{t("회전 모드에서 선택한 관절의 링을 끌어 돌려요.")} <span className="text-[var(--axis-x)]">{t("X 빨강")}</span> · <span className="text-[var(--axis-y)]">{t("Y 초록")}</span> · <span className="text-[var(--axis-z)]">{t("Z 파랑")}</span></dd>
              <dt className="font-semibold">{t("세부조정")}</dt>
              <dd className="text-[var(--muted)]">{t("마네킹 탭의 바디맵으로 관절을 고르고 각도·손 모양을 맞춰요.")}</dd>
              <dt className="font-semibold">{t("시점")}</dt>
              <dd className="text-[var(--muted)]">{t("빈 곳을 끌면 회전, 휠로 확대·축소, 오른쪽 버튼으로 이동해요.")}</dd>
              <dt className="font-semibold">{t("선택 해제")}</dt>
              <dd className="text-[var(--muted)]">{t("빈 곳을 누르거나")} <Kbd>Esc</Kbd></dd>
              <dt className="font-semibold">{t("되돌리기")}</dt>
              <dd className="text-[var(--muted)]"><Kbd>Ctrl</Kbd>+<Kbd>Z</Kbd> {t("· 다시")} <Kbd>Ctrl</Kbd>+<Kbd>Y</Kbd></dd>
            </dl>
            <p className="mt-3 text-[var(--muted)]">{limitJoints ? t("관절이 자연스러운 범위에서 움직여요.") : t("자연스러운 범위가 꺼져 있어 관절이 부자연스럽게 꺾일 수 있어요.")}</p>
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
  const t = useT();
  return <label className="flex cursor-pointer items-start gap-2 rounded-md p-2 hover:bg-[var(--surface-2)]">
    <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--accent)]" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    <span><span className="block font-medium">{t(label)}</span>{note && <span className="block text-[11px] text-[var(--muted)]">{t(note)}</span>}</span>
  </label>;
}
