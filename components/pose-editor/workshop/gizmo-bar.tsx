"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { MousePointer2, Move, RotateCw } from "lucide-react";
import { controlJoint } from "@/lib/pose/ultimate-rig-controls-map";
import type { UltimateJointId } from "@/lib/pose/ultimate-rig";

/**
 * What a canvas gesture on the selected joint does (개발 전달 v1.1 §5, prototype `gizmo`):
 * - select (Q): points only pick, no rings, no hand/foot dragging.
 * - move (W): wrist and ankle points drag through the limb's IK (IK only), the hips point moves the
 *   whole body (IK or FK), and the selected movable joint shows world-axis arrows (one axis at a time).
 *   Another joint keeps its rings (it only rotates, the prototype's `effGizmo`) while W stays pressed.
 * - rotate (E): the selected joint's rings; wrist, ankle and hips points still drag (the workroom's behavior before modes).
 * IK / FK (the bar's chip, `ik`): FK turns every joint into rotation only, except the hips' move.
 * Editor state only, never saved.
 */
export type GizmoMode = "select" | "move" | "rotate";

/** The workroom's start: rings and hand/foot dragging, as before the modes existed. */
export const DEFAULT_GIZMO: GizmoMode = "rotate";

const KEYS: Record<string, GizmoMode> = { KeyQ: "select", KeyW: "move", KeyE: "rotate" };

/** Wrists and ankles move by IK (IK only); the hips move the whole body in IK and FK (분석 5장 질문 1). */
export function canMove(joint: UltimateJointId | null, ik: boolean): boolean {
  const kind = controlJoint(joint)?.kind;
  return kind === "root" || (ik && kind === "end");
}

/** Move falls back to rotate on a joint that cannot move (the prototype's `effGizmo`). */
export function effectiveGizmo(mode: GizmoMode, joint: UltimateJointId | null, ikDragging: boolean): GizmoMode {
  return mode === "move" && joint && !canMove(joint, ikDragging) ? "rotate" : mode;
}

/** Whether points can be dragged at all in this mode (select only picks). */
export function dragsPoints(mode: GizmoMode): boolean {
  return mode !== "select";
}

/**
 * What each bar button's tooltip says (prototype `updateHint`; until 2026-12-09 a line that stayed
 * above the bar). `lines` describe the mode, `context` the current selection. `note` marks W's
 * answer on a joint that cannot move: W can stay pressed there and the joint rotates instead (no
 * toast). `hasPoints` is false in a 2-person scene before a person is picked, when no points are drawn.
 */
export type GizmoTip = { lines: string[]; context: string | null; note: boolean };

export function modeTip(mode: GizmoMode, joint: UltimateJointId | null, ik: boolean, hasPoints: boolean): GizmoTip {
  const tip = (lines: string[], context: string | null = null, note = false): GizmoTip =>
    ({ lines, context: context ?? (hasPoints ? null : "이름표를 눌러 인물을 고르면 관절 점이 보여요"), note });
  if (mode === "select") return tip(["점을 눌러 관절을 골라요 · 빈 곳을 끌면 시점이 돌아가요", "링·점 끌기 없이 고르기만 해요"]);
  if (mode === "move") {
    const lines = ik
      ? ["점 끌기: 손목·발목은 팔·다리 전체가 따라오고, 엉덩이는 몸 전체가 움직여요", "화살표: 한 축으로만 옮겨요"]
      : ["FK라 엉덩이 점만 끌어 옮겨요(몸 전체)", "화살표: 한 축으로만 옮겨요"];
    if (joint && !canMove(joint, ik)) return tip(lines, ik ? "고른 관절은 회전만 돼요 · 손목·발목·엉덩이 점은 끌어서 옮겨요" : "FK라 고른 관절은 회전만 돼요 · 엉덩이 점은 끌어서 옮겨요", true);
    return tip(lines);
  }
  return tip(["링을 돌려 방향을 바꿔요", ik ? "손목·발목·엉덩이 점은 끌어서 옮겨요" : "엉덩이 점은 끌어서 옮겨요"],
    controlJoint(joint)?.kind === "finger" ? "손가락은 손 지도와 손 모양이 편해요" : null);
}

/** The IK / FK chip's tooltip: what dragging does right now (joint-overlay: `canMove`, pins, hips). */
export function ikTip(ik: boolean): string[] {
  return ik
    ? ["W·E에서 손목·발목 점을 끌면 팔·다리 전체가 따라와요", "고정한 손·발은 그 자리에 남아요 · 엉덩이 점을 끌면 몸 전체가 움직여요", "누르면 FK로 바꿔요"]
    : ["손·발 끌기 없이 관절을 하나씩 링으로 돌려 자세를 잡아요", "엉덩이 점은 끌어서 옮겨요 · 손·발 고정은 쉬어요", "누르면 IK로 바꿔요"];
}

/**
 * The mouse cursor over the canvas per mode: the same icon as the bar's button (lucide geometry),
 * white under dark so it reads on both the light floor and the dark side bands. Points keep their own
 * hover cursor (joint-overlay), and a drag shows "grabbing".
 */
const CURSOR_ICONS: Record<GizmoMode, { body: string; hotspot: number }> = {
  select: { body: '<path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z"/>', hotspot: 4 },
  move: { body: '<path d="M12 2v20"/><path d="m15 19-3 3-3-3"/><path d="m19 9 3 3-3 3"/><path d="M2 12h20"/><path d="m5 9-3 3 3 3"/><path d="m9 5 3-3 3 3"/>', hotspot: 14 },
  rotate: { body: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>', hotspot: 14 },
};
export function gizmoCursor(mode: GizmoMode): string {
  const { body, hotspot } = CURSOR_ICONS[mode];
  const svg = (stroke: string, width: number) => `<g fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${body}</g>`;
  const image = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24">${svg("#ffffff", 4.5)}${svg("#2a2433", 2)}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(image)}") ${hotspot} ${hotspot}, ${mode === "select" ? "default" : mode === "move" ? "move" : "crosshair"}`;
}

const MODES: { mode: GizmoMode; label: string; key: string; Icon: typeof Move }[] = [
  { mode: "select", label: "선택", key: "Q", Icon: MousePointer2 },
  { mode: "move", label: "이동", key: "W", Icon: Move },
  { mode: "rotate", label: "회전", key: "E", Icon: RotateCw },
];

/**
 * Q/W/E buttons at the canvas's bottom center, shown whenever a new-rig figure is on screen, then
 * a divider and the IK / FK chip (its text is the current one; it replaced the "손·발 점 드래그"
 * view option, the same state). `active` is the chosen mode: W stays pressed on a joint that only rotates.
 * Each button explains itself in a tooltip (`modeTip`, `ikTip`); `joint` and `hasPoints` feed its context line.
 */
export function GizmoBar({ active, onChange, ik, onIkChange, joint, hasPoints }: { active: GizmoMode; onChange: (mode: GizmoMode) => void; ik: boolean; onIkChange: (ik: boolean) => void; joint: UltimateJointId | null; hasPoints: boolean }) {
  const id = useId();
  return (
    <div role="toolbar" aria-label="조작 모드" data-gizmo-bar="" className="pointer-events-auto relative flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow-md">
      {MODES.map(({ mode, label, key, Icon }) => {
        const pressed = active === mode;
        const tip = modeTip(mode, joint, ik, hasPoints);
        return (
          <span key={mode} className="group/tip contents">
            <button type="button" aria-label={`${label} (${key})`} aria-describedby={`${id}-${mode}`} aria-pressed={pressed} onClick={() => onChange(mode)}
              className={`flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border px-3 text-xs transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] sm:h-9 sm:pointer-coarse:h-11 ${pressed
                ? "border-[var(--accent)] bg-[var(--accent)]/10 font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]"
                : "border-transparent font-medium text-[var(--foreground)] hover:bg-[var(--surface-2)]"}`}>
              <Icon size={16} aria-hidden="true" />
              <span aria-hidden="true">{label}</span>
              <kbd aria-hidden="true" className="hidden rounded border border-[var(--border)] bg-[var(--background)] px-1 font-mono text-[10px] text-[var(--muted)] sm:inline">{key}</kbd>
            </button>
            <BarTip id={`${id}-${mode}`} name={`gizmo-${mode}`} title={<>{label} <kbd className="rounded bg-white/15 px-1 font-mono text-[10px]">{key}</kbd></>}
              lines={tip.lines} context={tip.context} note={tip.note} />
          </span>
        );
      })}
      <span aria-hidden="true" className="mx-0.5 h-6 w-px bg-[var(--border)]" />
      <span className="group/tip contents">
        <button type="button" data-ik-chip="" aria-label={`IK·FK 전환, 지금 ${ik ? "IK" : "FK"}`} aria-describedby={`${id}-ik`} onClick={() => onIkChange(!ik)}
          className="flex h-11 min-w-11 items-center justify-center rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2.5 font-mono text-xs font-semibold text-[var(--accent)] transition hover:border-[var(--accent)]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] sm:h-9 sm:pointer-coarse:h-11">
          {ik ? "IK" : "FK"}
        </button>
        <BarTip id={`${id}-ik`} name="ik" title={ik ? "지금 IK" : "지금 FK"} lines={ikTip(ik)} context={null} note={false} />
      </span>
    </div>
  );
}

/**
 * A bar button's tooltip: above the bar, centered on it (so it never leaves the canvas on a phone),
 * shown while its button (inside the same `group/tip` wrapper, `display: contents`) is hovered with
 * a mouse or focused from the keyboard. No hover on touch screens (a tap would leave it stuck): the
 * `?` help says the same. It passes the pointer through
 * (wheel and pinch reach the canvas) and stays in the DOM for `aria-describedby`. DOM, never captured.
 */
function BarTip({ id, name, title, lines, context, note }: { id: string; name: string; title: ReactNode; lines: string[]; context: string | null; note: boolean }) {
  return (
    <span id={id} role="tooltip" data-bar-tip={name}
      className="pointer-events-none invisible absolute bottom-full left-1/2 z-20 mb-2 w-max max-w-[min(22rem,calc(100cqw-1.5rem))] -translate-x-1/2 break-keep rounded-md bg-[var(--foreground)] px-3 py-2 text-left text-[11px] leading-normal text-white opacity-0 shadow-md transition-opacity pointer-fine:group-hover/tip:visible pointer-fine:group-hover/tip:opacity-100 group-has-[:focus-visible]/tip:visible group-has-[:focus-visible]/tip:opacity-100">
      <span className="mb-1 block text-xs font-semibold">{title}</span>
      {lines.map((line) => <span key={line} className="block">{line}</span>)}
      {context && <span data-tip-context="" data-note={note ? "" : undefined} className={`mt-1 block border-t border-white/20 pt-1 ${note ? "font-semibold" : "text-white/80"}`}>{context}</span>}
    </span>
  );
}

/**
 * Q/W/E switch modes. Read from `event.code`, so a Korean IME (ㅂ·ㅈ·ㄷ) still works. Ignored with
 * Ctrl/Meta/Alt, while typing, inside a popover that owns its keys (`data-own-keys`), and while a
 * dialog or menu is open.
 */
export function useGizmoKeys(enabled: boolean, onChange: (mode: GizmoMode) => void) {
  const latest = useRef(onChange);
  useEffect(() => { latest.current = onChange; });
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const mode = KEYS[event.code];
      if (!mode || event.metaKey || event.ctrlKey || event.altKey || event.repeat || event.isComposing) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.closest('[role="dialog"], [role="menu"], [data-own-keys]'))) return;
      if (document.querySelector('[aria-modal="true"], [role="menu"]')) return;
      event.preventDefault();
      latest.current(mode);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
