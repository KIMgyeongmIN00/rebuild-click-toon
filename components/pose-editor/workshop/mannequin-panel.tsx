"use client";

import { useT } from "@/lib/i18n/client";
import { useMemo } from "react";
import type { UltimateJointId, UltimateRigPose } from "@/lib/pose/ultimate-rig";
import type { UltimateEffector } from "@/lib/pose/ultimate-rig-ik";
import type { FigurePins } from "@/lib/pose/ultimate-rig-pins";
import { controlJoint, handSideOf } from "@/lib/pose/ultimate-rig-controls-map";
import { BodyMap } from "./body-map";
import { JointCard } from "./joint-card";
import { HandShapeCard, PoseToolsCard } from "./pose-tool-cards";
import type { GizmoMode } from "./gizmo-bar";
import type { OverlayLink } from "./joint-overlay";

export type MannequinPanelProps = {
  pose: UltimateRigPose;
  /** The selected joint, shared with the canvas. */
  joint: string | null;
  onSelectJoint: (joint: UltimateJointId | null) => void;
  limitJoints: boolean;
  /** IK (the gizmo bar's chip): pins act and hands and feet drag their limb. */
  ikDragging: boolean;
  /** A complete new pose for the selected figure; `message` is shown as a toast. */
  /** A new pose, or an update of the latest one (a slider changes one joint without undoing edits made since this render). */
  onChange: (pose: UltimateRigPose | ((current: UltimateRigPose) => UltimateRigPose), message?: string) => void;
  /** 포즈 복사 / 붙여넣기: editor state only, never saved with the scene. */
  clipboard: UltimateRigPose | null;
  onCopy: (pose: UltimateRigPose) => void;
  /** Q/W/E: in W the card shows a movable joint's position. */
  gizmo: GizmoMode;
  /** The canvas's overlay: live joint positions, typed moves, pins. */
  link: OverlayLink;
  /** This figure's pinned hands and feet (editor state). */
  pins: FigurePins | undefined;
  onTogglePin: (effector: UltimateEffector) => void;
  onGesture: (active: boolean) => void;
};

/** 세부조정 › 마네킹: body map (with the hand and foot locks), the selected joint's card, hand shapes and pose tools. */
export function MannequinPanel({ pose, joint, onSelectJoint, limitJoints, ikDragging, onChange, clipboard, onCopy, gizmo, link, pins, onTogglePin, onGesture }: MannequinPanelProps) {
  const t = useT();
  const selected = controlJoint(joint)?.id ?? null;
  const pinned = useMemo(() => new Set(Object.keys(pins ?? {}) as UltimateEffector[]), [pins]);
  return <div className="space-y-3">
    <section aria-labelledby="body-map-title" className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 id="body-map-title" className="text-sm font-semibold">{t("바디맵")}</h3>
        <span className="text-[11px] text-[var(--muted)]">{t("눌러서 선택 · 자물쇠로 고정")}</span>
      </div>
      <BodyMap selected={selected} onSelect={onSelectJoint} pinned={pinned} pinsActive={ikDragging} onTogglePin={onTogglePin} />
    </section>
    <JointCard pose={pose} joint={selected} limitJoints={limitJoints} ikDragging={ikDragging} onChange={onChange}
      gizmo={gizmo} link={link} pinned={pinned} onTogglePin={onTogglePin} onGesture={onGesture} />
    <HandShapeCard pose={pose} side={handSideOf(selected)} limitJoints={limitJoints} onChange={onChange} />
    <PoseToolsCard pose={pose} clipboard={clipboard} onCopy={onCopy} onChange={onChange} />
  </div>;
}
