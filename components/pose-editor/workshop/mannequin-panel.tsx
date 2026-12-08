"use client";

import type { UltimateJointId, UltimateRigPose } from "@/lib/pose/ultimate-rig";
import { controlJoint, handSideOf } from "@/lib/pose/ultimate-rig-controls-map";
import { BodyMap } from "./body-map";
import { JointCard } from "./joint-card";
import { HandShapeCard, PoseToolsCard } from "./pose-tool-cards";

export type MannequinPanelProps = {
  pose: UltimateRigPose;
  /** The selected joint, shared with the canvas. */
  joint: string | null;
  onSelectJoint: (joint: UltimateJointId | null) => void;
  limitJoints: boolean;
  ikDragging: boolean;
  /** A complete new pose for the selected figure; `message` is shown as a toast. */
  onChange: (pose: UltimateRigPose, message?: string) => void;
  /** 포즈 복사 / 붙여넣기: editor state only, never saved with the scene. */
  clipboard: UltimateRigPose | null;
  onCopy: (pose: UltimateRigPose) => void;
};

/** 세부조정 › 마네킹: body map, the selected joint's card, hand shapes and pose tools. */
export function MannequinPanel({ pose, joint, onSelectJoint, limitJoints, ikDragging, onChange, clipboard, onCopy }: MannequinPanelProps) {
  const selected = controlJoint(joint)?.id ?? null;
  return <div className="space-y-3">
    <section aria-labelledby="body-map-title" className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 id="body-map-title" className="text-sm font-semibold">바디맵</h3>
        <span className="text-[11px] text-[var(--muted)]">눌러서 관절 선택</span>
      </div>
      <BodyMap selected={selected} onSelect={onSelectJoint} />
    </section>
    <JointCard pose={pose} joint={selected} limitJoints={limitJoints} ikDragging={ikDragging} onChange={onChange} />
    <HandShapeCard pose={pose} side={handSideOf(selected)} limitJoints={limitJoints} onChange={onChange} />
    <PoseToolsCard pose={pose} clipboard={clipboard} onCopy={onCopy} onChange={onChange} />
  </div>;
}
