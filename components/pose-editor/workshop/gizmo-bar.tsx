"use client";

import { useEffect, useRef } from "react";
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
 * The line just above the bar (prototype `updateHint`). A `note` answers W where nothing can
 * move: W stays pressed and the note, right above the W button, says what happens instead (no
 * toast, which shows far from the bar). `hasPoints` is false in a 2-person scene before a person
 * is picked, when no points are drawn.
 */
export type GizmoHint = { text: string; note: boolean };

export function gizmoHint(mode: GizmoMode, joint: UltimateJointId | null, ik: boolean, hasPoints: boolean): GizmoHint {
  const info = (text: string): GizmoHint => ({ text, note: false });
  const note = (text: string): GizmoHint => ({ text, note: true });
  if (!joint && !hasPoints) return info("이름표를 눌러 인물을 고르면 관절 점이 보여요");
  if (!joint) {
    if (mode !== "move") return info("점을 눌러 관절을 골라요 · 빈 곳을 끌면 시점이 돌아가요");
    return ik ? info("손목·발목·엉덩이 점을 끌어 옮겨요") : note("FK라 손·발은 회전만 돼요 · 엉덩이 점은 끌어서 옮겨요");
  }
  if (mode === "select") return info("W 이동 · E 회전");
  const whole = joint === "root" ? "몸 전체" : joint.startsWith("wrist") ? "팔 전체" : "다리 전체";
  if (mode === "move") {
    if (canMove(joint, ik)) return info(`점 끌기: ${whole}${joint === "root" ? "" : "가 따라와요"} · 화살표: 한 축`);
    return note(ik ? "이 관절은 회전만 돼요 · 손목·발목·엉덩이 점은 끌어서 옮겨요" : "FK라 회전만 돼요 · 엉덩이 점은 끌어서 옮겨요");
  }
  if (controlJoint(joint)?.kind === "finger") return info("손가락은 손 지도와 손 모양이 편해요");
  return info(canMove(joint, ik) ? `링을 돌려 방향을 바꿔요 · 점을 끌면 ${whole}${joint === "root" ? "가 움직여요" : "가 따라와요"}` : "링을 돌려 방향을 바꿔요");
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
 */
export function GizmoBar({ active, onChange, ik, onIkChange }: { active: GizmoMode; onChange: (mode: GizmoMode) => void; ik: boolean; onIkChange: (ik: boolean) => void }) {
  return (
    <div role="toolbar" aria-label="조작 모드" data-gizmo-bar="" className="pointer-events-auto flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow-md">
      {MODES.map(({ mode, label, key, Icon }) => {
        const pressed = active === mode;
        return (
          <button key={mode} type="button" aria-label={`${label} (${key})`} title={`${label} (${key})`} aria-pressed={pressed} onClick={() => onChange(mode)}
            className={`flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border px-3 text-xs transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] sm:h-9 sm:pointer-coarse:h-11 ${pressed
              ? "border-[var(--accent)] bg-[var(--accent)]/10 font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]"
              : "border-transparent font-medium text-[var(--foreground)] hover:bg-[var(--surface-2)]"}`}>
            <Icon size={16} aria-hidden="true" />
            <span aria-hidden="true">{label}</span>
            <kbd aria-hidden="true" className="hidden rounded border border-[var(--border)] bg-[var(--background)] px-1 font-mono text-[10px] text-[var(--muted)] sm:inline">{key}</kbd>
          </button>
        );
      })}
      <span aria-hidden="true" className="mx-0.5 h-6 w-px bg-[var(--border)]" />
      <button type="button" data-ik-chip="" aria-label={ik ? "IK: 손·발을 끌면 팔·다리가 따라와요 · 눌러서 FK로" : "FK: 관절마다 회전만 해요 · 눌러서 IK로"}
        title={ik ? "IK ↔ FK 전환 (지금 IK: 손·발 끌기·고정)" : "IK ↔ FK 전환 (지금 FK: 회전만, 엉덩이는 이동)"} onClick={() => onIkChange(!ik)}
        className="flex h-11 min-w-11 items-center justify-center rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2.5 font-mono text-xs font-semibold text-[var(--accent)] transition hover:border-[var(--accent)]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] sm:h-9 sm:pointer-coarse:h-11">
        {ik ? "IK" : "FK"}
      </button>
    </div>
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
