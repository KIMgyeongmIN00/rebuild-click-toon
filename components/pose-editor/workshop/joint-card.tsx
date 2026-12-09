"use client";

import { useState, useSyncExternalStore } from "react";
import { Lock, LockOpen } from "lucide-react";
import { toast } from "sonner";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import type { UltimateJointId, UltimateRigPose } from "@/lib/pose/ultimate-rig";
import type { UltimateEffector } from "@/lib/pose/ultimate-rig-ik";
import { isLimbEffector } from "@/lib/pose/ultimate-rig-limb-ik";
import { canMove, effectiveGizmo, type GizmoMode } from "./gizmo-bar";
import type { OverlayLink } from "./joint-overlay";
import { ULTIMATE_JOINT_LIMITS } from "@/lib/pose/ultimate-rig-limits";
import { bendDirection, controlJoint, groupJoints, jointDisplayName, withObjectParticle, type JointKind } from "@/lib/pose/ultimate-rig-controls-map";
import { resetJoints } from "@/lib/pose/ultimate-rig-tools";

const AXES = [
  { name: "X", color: "var(--axis-x)" },
  { name: "Y", color: "var(--axis-y)" },
  { name: "Z", color: "var(--axis-z)" },
] as const;

const KIND_LABEL: Record<JointKind, string> = {
  root: "몸 중심",
  rotate: "회전 관절",
  hinge: "경첩 관절",
  end: "손·발 끝점",
  finger: "손가락 마디",
};

/** What an axis does on the joints whose meaning is fixed by the rig (see lib/pose/ultimate-rig-limits.ts). */
function axisMeaning(id: UltimateJointId, axis: number): string | null {
  if (id.startsWith("elbow_")) return axis === 1 ? "굽힘" : axis === 0 ? "비틀기" : null;
  if (id.startsWith("knee_")) return axis === 0 ? "굽힘" : null;
  if (controlJoint(id)?.kind === "finger" && axis === 2) return "굽힘";
  if (id === "root" && axis === 1) return "방향";
  return null;
}

function hingeNote(id: UltimateJointId): string | null {
  if (id.startsWith("elbow_")) return "팔꿈치는 굽힘(Y)과 아래팔 비틀기(X)만 움직여요.";
  if (id.startsWith("knee_")) return "무릎은 X축으로만 굽혀요 (0–145°).";
  return null;
}

const toDegrees = (radians: number) => Math.round(radians * 180 / Math.PI);

const BUTTON = "inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs hover:border-[var(--accent)]/50 disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:h-11";

/**
 * 위치 (cm): the joint's world position, the same axes and colors as W's arrows (Y is the height
 * above the floor). Typing a value and pressing Enter (or leaving the field) moves the hand or
 * foot there by IK, or the whole body for the hips; one undo step. Follows the canvas otherwise.
 */
function PositionFields({ joint, link }: { joint: UltimateJointId; link: OverlayLink }) {
  const readout = useSyncExternalStore(link.subscribe, link.readout, () => null);
  const position = readout?.joint === joint ? readout.position : null;
  const [draft, setDraft] = useState<{ axis: number; text: string } | null>(null);
  const shown = (axis: number) => draft?.axis === axis ? draft.text : position ? (position[axis] * 100).toFixed(1) : "";
  const commit = (axis: number) => {
    const text = draft?.axis === axis ? draft.text : null;
    setDraft(null);
    if (text === null || !position) return;
    const value = Number(text.replace(",", "."));
    if (!Number.isFinite(value) || Math.abs(value / 100 - position[axis]) < 5e-4) return;
    const next = [...position] as [number, number, number];
    next[axis] = value / 100;
    const result = link.moveJoint(joint, next);
    if (result && !result.reached) toast.error(FRIENDLY.jointOutOfReach, { description: "닿는 데까지만 옮겼어요. 몸을 옮기거나 고정을 풀어 보세요." });
  };
  return <div className="space-y-1.5" data-position-fields="">
    <p className="text-[11px] text-[var(--muted)]">위치 (cm) · 화살표와 같은 색, Y는 바닥에서의 높이</p>
    <div className="grid grid-cols-3 gap-2">
      {AXES.map(({ name, color }, axis) => <label key={name} className="flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] pl-1 focus-within:border-[var(--accent)]">
        <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded font-mono text-[11px] font-semibold text-white" style={{ background: color }}>{name}</span>
        <input inputMode="decimal" aria-label={`${name} 위치 (cm)`} disabled={!position} value={shown(axis)}
          className="h-8 w-full min-w-0 bg-transparent pr-1 text-right font-mono text-xs tabular-nums outline-none pointer-coarse:h-11"
          onFocus={(event) => { setDraft({ axis, text: event.target.value }); event.target.select(); }}
          onChange={(event) => setDraft({ axis, text: event.target.value })}
          onBlur={() => commit(axis)}
          onKeyDown={(event) => {
            if (event.key === "Enter") { event.preventDefault(); (event.target as HTMLInputElement).blur(); }
            else if (event.key === "Escape") { event.stopPropagation(); setDraft(null); (event.target as HTMLInputElement).blur(); }
          }} />
      </label>)}
    </div>
  </div>;
}

/**
 * 선택한 관절 카드: the joint's name and kind, one slider per rotation axis, and
 * resets to the standing pose. Sliders write the bone's Euler channel directly
 * (no quaternion round trip), clamping only the moved axis while limits are on.
 * In W on a joint that moves (hands and feet in IK, the hips), position fields (cm) take the
 * sliders' place, as in the prototype; a hand or foot also gets its pin button (IK only).
 */
export function JointCard({ pose, joint, limitJoints, ikDragging, onChange, gizmo, link, pinned, onTogglePin, onGesture }: {
  pose: UltimateRigPose;
  joint: UltimateJointId | null;
  limitJoints: boolean;
  ikDragging: boolean;
  onChange: (pose: UltimateRigPose | ((current: UltimateRigPose) => UltimateRigPose), message?: string) => void;
  gizmo: GizmoMode;
  link: OverlayLink;
  /** The hands and feet pinned on this figure. */
  pinned: ReadonlySet<UltimateEffector>;
  onTogglePin: (effector: UltimateEffector) => void;
  /** A slider drag starts or ends (one undo step per drag). */
  onGesture: (active: boolean) => void;
}) {
  const info = controlJoint(joint);
  const positionMode = !!joint && effectiveGizmo(gizmo, joint, ikDragging) === "move" && canMove(joint, ikDragging);
  const effector = isLimbEffector(joint) ? joint : null;
  return <section aria-labelledby="joint-card-title" className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
    <h3 id="joint-card-title" className="text-sm font-semibold">선택한 관절</h3>
    {!joint || !info ? <p className="text-xs text-[var(--muted)]">캔버스나 바디맵에서 관절을 고르세요.</p> : <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{jointDisplayName(joint)}</span>
        <span className="rounded bg-[var(--surface-2)] px-2 py-1 text-[11px] text-[var(--muted)]">
          {info.kind === "end" && !ikDragging ? KIND_LABEL.rotate : KIND_LABEL[info.kind]}
        </span>
        {effector && pinned.has(effector) && <span className="inline-flex items-center gap-1 rounded bg-[var(--accent)]/15 px-2 py-1 text-[11px] font-medium text-[var(--accent)]"><Lock size={12} aria-hidden="true" />{ikDragging ? "고정됨" : "고정 (FK에서 쉬는 중)"}</span>}
      </div>
      {info.kind === "end" && ikDragging && gizmo !== "select" && <p className="text-xs text-[var(--muted)]">캔버스에서 점을 끌면 {info.group.endsWith("팔") ? "팔" : "다리"} 전체가 따라와요.</p>}
      {info.kind === "root" && gizmo !== "select" && <p className="text-xs text-[var(--muted)]">캔버스에서 엉덩이 점을 끌면 몸 전체가 움직여요. 발을 고정하고 내리면 앉아요.</p>}
      {positionMode && <PositionFields joint={joint} link={link} />}
      {!positionMode && <div className="space-y-2">
        {AXES.map(({ name, color }, axis) => {
          const [min, max] = ULTIMATE_JOINT_LIMITS[joint][axis];
          if (limitJoints && min === max) return null;
          const rotation = pose.joints[joint] ?? [0, 0, 0];
          const degrees = toDegrees(rotation[axis]);
          // A bend slider always starts straight at its left end: the left elbow and left
          // knuckles bend toward negative degrees, so they show the value turned around.
          const direction = bendDirection(joint, axis);
          const shown = direction * degrees || 0;
          const [shownMin, shownMax] = direction === 1 ? [min, max] : [-max || 0, -min || 0];
          const low = limitJoints ? Math.min(shownMin, shown) : Math.min(-180, shown);
          const high = limitJoints ? Math.max(shownMax, shown) : Math.max(180, shown);
          const meaning = axisMeaning(joint, axis);
          const label = `${name}축 회전${meaning ? ` (${meaning})` : ""}`;
          return <label key={name} className="grid grid-cols-[4.5rem_1fr_2.5rem] items-center gap-2 text-xs">
            <span className="flex items-center gap-1">
              <span aria-hidden="true" className="flex size-5 items-center justify-center rounded font-mono text-[11px] font-semibold text-white" style={{ background: color }}>{name}</span>
              {meaning && <span className="text-[var(--muted)]">{meaning}</span>}
            </span>
            <input type="range" aria-label={label} aria-valuetext={`${shown}°`} className="w-full accent-[var(--accent)]" min={low} max={high} step={1} value={shown}
              onPointerDown={() => onGesture(true)} onPointerUp={() => onGesture(false)} onPointerCancel={() => onGesture(false)} onBlur={() => onGesture(false)}
              onChange={(event) => {
                const next: [number, number, number] = [...rotation];
                const value = direction * Number(event.target.value);
                next[axis] = (limitJoints ? Math.max(min, Math.min(max, value)) : value) * Math.PI / 180;
                // Only this joint, on the latest pose: a pinned limb re-solved since this render (the
                // chest turning under a pinned hand) keeps its new angles instead of snapping back.
                onChange((current) => ({ ...current, joints: { ...current.joints, [joint]: next } }));
              }} />
            <output className="text-right font-mono tabular-nums text-[var(--muted)]">{shown}°</output>
          </label>;
        })}
        {limitJoints && hingeNote(joint) && <p className="text-[11px] text-[var(--muted)]">{hingeNote(joint)}</p>}
        {limitJoints && !hingeNote(joint) && ULTIMATE_JOINT_LIMITS[joint].some(([min, max]) => min === max) && <p className="text-[11px] text-[var(--muted)]">움직이지 않는 축은 관절 회전 제한을 끄면 보여요.</p>}
      </div>}
      <div className="flex flex-wrap gap-2">
        {effector && <button type="button" className={BUTTON} aria-pressed={pinned.has(effector)} disabled={!ikDragging}
          title={ikDragging ? undefined : "고정은 IK에서 작동해요"} onClick={() => onTogglePin(effector)}>
          {pinned.has(effector) ? <LockOpen size={14} aria-hidden="true" /> : <Lock size={14} aria-hidden="true" />}
          {pinned.has(effector) ? "고정 풀기" : "이 위치에 고정"}
        </button>}
        <button type="button" className={BUTTON}
          onClick={() => onChange(resetJoints(pose, [joint]), `${withObjectParticle(info.label)} 기본 서기로 되돌렸어요`)}>관절 초기화</button>
        <button type="button" className={BUTTON}
          onClick={() => onChange(resetJoints(pose, groupJoints(info.group)), `${withObjectParticle(info.group)} 기본 서기로 되돌렸어요`)}>{info.group} 초기화</button>
      </div>
      {effector && !ikDragging && <p className="text-[11px] text-[var(--muted)]">고정은 IK에서 작동해요. 기즈모 바의 칩을 눌러 IK로 바꿔요.</p>}
    </>}
  </section>;
}
