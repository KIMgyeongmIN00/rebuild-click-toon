"use client";

import { ULTIMATE_JOINTS, type UltimateJointId, type UltimateRigPose } from "@/lib/pose/ultimate-rig";
import { ULTIMATE_JOINT_LIMITS, clampUltimateRotation } from "@/lib/pose/ultimate-rig-limits";
import { applySquat, solveSquat } from "@/lib/pose/ultimate-rig-commands";

const joints = Object.keys(ULTIMATE_JOINTS) as UltimateJointId[];

const geometry = { upperLeg: 1.9094, lowerLeg: 2.0141, lowerRestPitch: Math.atan2(0.1135, 2.0109) };
const maxSquatKnee = solveSquat(1, geometry).maxKneeRadians;

export function UltimateRigControls({ pose, selected, limitJoints, onSelect, onChange }: {
  pose: UltimateRigPose;
  selected: string | null;
  limitJoints: boolean;
  onSelect: (joint: string | null) => void;
  onChange: (pose: UltimateRigPose) => void;
}) {
  const joint: UltimateJointId = selected && selected in ULTIMATE_JOINTS ? selected as UltimateJointId : "elbow_l";
  const rotation = pose.joints[joint] ?? [0, 0, 0];
  return <div className="space-y-3 text-xs">
    <label className="block">관절
      <select className="mt-1 w-full rounded-lg bg-[var(--surface-2)] p-2" value={joint} onChange={(event) => onSelect(event.target.value)}>
        {joints.map((id) => <option key={id} value={id}>{ULTIMATE_JOINTS[id].label}</option>)}
      </select>
    </label>
    {(["X", "Y", "Z"] as const).map((axis, index) => {
      const [min, max] = ULTIMATE_JOINT_LIMITS[joint][index];
      const degrees = Math.round(rotation[index] * 180 / Math.PI);
      return <label className="block" key={axis}>{axis}: {degrees}° {limitJoints && min === max ? "(잠김)" : ""}
        <input aria-label={`${axis} 회전`} className="mt-2 block w-full accent-[var(--accent)]" type="range" min={limitJoints ? Math.min(min, degrees) : Math.min(-360, degrees)} max={limitJoints ? Math.max(max, degrees) : Math.max(360, degrees)} disabled={limitJoints && min === max} value={degrees} onChange={(event) => {
          const next: [number, number, number] = [...rotation];
          next[index] = Number(event.target.value) * Math.PI / 180;
          onChange({ ...pose, joints: { ...pose.joints, [joint]: limitJoints ? clampUltimateRotation(joint, next) : next } });
        }} />
      </label>;
    })}
  </div>;
}

export function UltimatePoseControls({ pose, onChange }: { pose: UltimateRigPose; onChange: (pose: UltimateRigPose) => void }) {
  const depth = Math.max(0, Math.min(1, ((pose.joints.knee_l?.[0] ?? 0) + (pose.joints.knee_r?.[0] ?? 0)) / (2 * maxSquatKnee)));
  return <div className="space-y-3 text-xs">
    <label className="block">앉는 깊이 (양쪽 무릎 기준): {Math.round(depth * 100)}%
      <input aria-label="앉는 깊이" className="mt-2 block w-full accent-[var(--accent)]" type="range" min="0" max="1" step="0.01" value={depth} onChange={(event) => onChange(applySquat(pose, Number(event.target.value), geometry).pose)} />
    </label>
    <button type="button" className="rounded-lg bg-[var(--surface-2)] px-3 py-2 hover:bg-[var(--accent)]/15" onClick={() => onChange({ ...pose, joints: {} })}>선택 인물 포즈 초기화</button>
  </div>;
}
