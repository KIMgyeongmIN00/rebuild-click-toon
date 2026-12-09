"use client";

import { useEffect, useRef } from "react";
import { MousePointer2, Move, RotateCw } from "lucide-react";
import { controlJoint } from "@/lib/pose/ultimate-rig-controls-map";
import type { UltimateJointId } from "@/lib/pose/ultimate-rig";

/**
 * What a canvas gesture on the selected joint does (개발 전달 v1.1 §5, prototype `gizmo`):
 * - select (Q): points only pick, no rings, no hand/foot dragging.
 * - move (W): wrist and ankle points drag through the limb's IK, no rings.
 * - rotate (E): the selected joint's rings; wrist and ankle points still drag (the workroom's behavior before modes).
 * Editor state only, never saved.
 */
export type GizmoMode = "select" | "move" | "rotate";

/** The workroom's start: rings and hand/foot dragging, as before the modes existed. */
export const DEFAULT_GIZMO: GizmoMode = "rotate";

const KEYS: Record<string, GizmoMode> = { KeyQ: "select", KeyW: "move", KeyE: "rotate" };

/** Only wrists and ankles move (by IK), and only while "손·발 점 드래그" is on. */
export function canMove(joint: UltimateJointId | null, ikDragging: boolean): boolean {
  return ikDragging && controlJoint(joint)?.kind === "end";
}

/** Move falls back to rotate on a joint that cannot move (the prototype's `effGizmo`). */
export function effectiveGizmo(mode: GizmoMode, joint: UltimateJointId | null, ikDragging: boolean): GizmoMode {
  return mode === "move" && joint && !canMove(joint, ikDragging) ? "rotate" : mode;
}

/** Whether wrist and ankle points can be dragged in this mode. */
export function dragsLimbs(mode: GizmoMode, ikDragging: boolean): boolean {
  return ikDragging && mode !== "select";
}

/** Toast for W on a joint that cannot move; null when it can. */
export function moveRefusal(joint: UltimateJointId | null, ikDragging: boolean): string | null {
  if (!joint || canMove(joint, ikDragging)) return null;
  // Hips dragging is not built yet (분석 문서 6단계), so the message names only what moves today.
  return ikDragging ? "이동은 손목·발목만 돼요 · 이 관절은 회전만 돼요" : "손·발 점 드래그가 꺼져 있어 회전만 돼요";
}

/**
 * The line at the bottom of the canvas (prototype `updateHint`). `hasPoints` is false in a
 * 2-person scene before a person is picked, when no points are drawn.
 */
export function gizmoHint(mode: GizmoMode, joint: UltimateJointId | null, ikDragging: boolean, hasPoints: boolean): string {
  if (!joint) return hasPoints ? "점을 눌러 관절을 골라요 · 빈 곳을 끌면 시점이 돌아가요" : "이름표를 눌러 인물을 고르면 관절 점이 보여요";
  if (mode === "select") return "W 이동 · E 회전";
  const info = controlJoint(joint);
  const limb = joint.startsWith("wrist") ? "팔 전체" : "다리 전체";
  const effective = effectiveGizmo(mode, joint, ikDragging);
  if (effective === "move") return `점 끌기: ${limb}가 따라와요`;
  let hint = info?.kind === "finger" ? "손가락은 손 지도와 손 모양이 편해요"
    : canMove(joint, ikDragging) ? `링을 돌려 방향을 바꿔요 · 점을 끌면 ${limb}가 따라와요`
    : "링을 돌려 방향을 바꿔요";
  if (mode === "move") hint = `이 관절은 회전만 돼요 · ${hint}`;
  return hint;
}

const MODES: { mode: GizmoMode; label: string; key: string; Icon: typeof Move }[] = [
  { mode: "select", label: "선택", key: "Q", Icon: MousePointer2 },
  { mode: "move", label: "이동", key: "W", Icon: Move },
  { mode: "rotate", label: "회전", key: "E", Icon: RotateCw },
];

/** Q/W/E buttons under the canvas while a joint is selected. `active` is the effective mode. */
export function GizmoBar({ active, onChange }: { active: GizmoMode; onChange: (mode: GizmoMode) => void }) {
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
