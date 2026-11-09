"use client";

import { ULTIMATE_PRESET_GROUPS, ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } from "@/lib/pose/ultimate-rig-presets";
import type { UltimateRigPose } from "@/lib/pose/ultimate-rig";

export function UltimateRigPresets({ onApply }: { onApply: (pose: UltimateRigPose, id: string) => void }) {
  return <div className="space-y-3">
    <p className="text-xs text-[var(--muted)]">새 모델용 기본 자세입니다. 손 접촉과 소품은 직접 조정해 주세요.</p>
    {ULTIMATE_PRESET_GROUPS.map((group) => <div key={group}>
      <div className="mb-1 text-xs font-medium text-[var(--muted)]">{group}</div>
      <div className="grid grid-cols-2 gap-1.5">
        {ULTIMATE_RIG_PRESETS.filter((preset) => preset.group === group).map((preset) => <button
          key={preset.id} type="button" onClick={() => onApply(ultimatePoseForPreset(preset), preset.id)}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-xs text-[var(--foreground)] hover:border-[var(--accent)]"
        >{preset.label}</button>)}
      </div>
    </div>)}
  </div>;
}
