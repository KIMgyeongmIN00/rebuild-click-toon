"use client";

import type { UltimateJointId, UltimateRigPose } from "@/lib/pose/ultimate-rig";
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

/**
 * 선택한 관절 카드: the joint's name and kind, one slider per rotation axis, and
 * resets to the standing pose. Sliders write the bone's Euler channel directly
 * (no quaternion round trip), clamping only the moved axis while limits are on.
 */
export function JointCard({ pose, joint, limitJoints, ikDragging, onChange }: {
  pose: UltimateRigPose;
  joint: UltimateJointId | null;
  limitJoints: boolean;
  ikDragging: boolean;
  onChange: (pose: UltimateRigPose, message?: string) => void;
}) {
  const info = controlJoint(joint);
  return <section aria-labelledby="joint-card-title" className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
    <h3 id="joint-card-title" className="text-sm font-semibold">선택한 관절</h3>
    {!joint || !info ? <p className="text-xs text-[var(--muted)]">캔버스나 바디맵에서 관절을 고르세요.</p> : <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{jointDisplayName(joint)}</span>
        <span className="rounded bg-[var(--surface-2)] px-2 py-1 text-[11px] text-[var(--muted)]">
          {info.kind === "end" && !ikDragging ? KIND_LABEL.rotate : KIND_LABEL[info.kind]}
        </span>
      </div>
      {info.kind === "end" && ikDragging && <p className="text-xs text-[var(--muted)]">캔버스에서 점을 끌면 팔·다리 전체가 따라와요.</p>}
      <div className="space-y-2">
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
              onChange={(event) => {
                const next: [number, number, number] = [...rotation];
                const value = direction * Number(event.target.value);
                next[axis] = (limitJoints ? Math.max(min, Math.min(max, value)) : value) * Math.PI / 180;
                onChange({ ...pose, joints: { ...pose.joints, [joint]: next } });
              }} />
            <output className="text-right font-mono tabular-nums text-[var(--muted)]">{shown}°</output>
          </label>;
        })}
        {limitJoints && hingeNote(joint) && <p className="text-[11px] text-[var(--muted)]">{hingeNote(joint)}</p>}
        {limitJoints && !hingeNote(joint) && ULTIMATE_JOINT_LIMITS[joint].some(([min, max]) => min === max) && <p className="text-[11px] text-[var(--muted)]">움직이지 않는 축은 관절 회전 제한을 끄면 보여요.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="h-8 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs hover:border-[var(--accent)]/50"
          onClick={() => onChange(resetJoints(pose, [joint]), `${withObjectParticle(info.label)} 기본 서기로 되돌렸어요`)}>관절 초기화</button>
        <button type="button" className="h-8 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs hover:border-[var(--accent)]/50"
          onClick={() => onChange(resetJoints(pose, groupJoints(info.group)), `${withObjectParticle(info.group)} 기본 서기로 되돌렸어요`)}>{info.group} 초기화</button>
      </div>
    </>}
  </section>;
}
