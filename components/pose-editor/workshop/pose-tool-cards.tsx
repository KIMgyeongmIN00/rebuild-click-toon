"use client";

import { useT } from "@/lib/i18n/client";
import type { ReactNode } from "react";
import type { UltimateRigPose } from "@/lib/pose/ultimate-rig";
import { HAND_SHAPES, applyHandShape, basePose, copySide, flipPose, gripShape, handGrip, type HandShape } from "@/lib/pose/ultimate-rig-tools";
import { Button } from "@/components/ui/button";


function Card({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) {
  const t = useT();
  return <section aria-labelledby={id} className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
    <div className="flex items-baseline justify-between gap-2">
      <h3 id={id} className="text-sm font-semibold">{t(title)}</h3>
      {aside && <span className="text-[11px] text-[var(--muted)]">{aside}</span>}
    </div>
    {children}
  </section>;
}

/**
 * 손 모양: five presets and a grip slider for one hand (the side of the selected arm
 * or hand joint) or both. Every finger is set on its own; ring and little fingers do
 * not follow the middle finger.
 */
export function HandShapeCard({ pose, side, limitJoints, onChange }: {
  pose: UltimateRigPose;
  /** The selected arm/hand joint's side; null shapes both hands. */
  side: "l" | "r" | null;
  limitJoints: boolean;
  onChange: (pose: UltimateRigPose, message?: string) => void;
}) {
  const t = useT();
  const sides: ("l" | "r")[] = side ? [side] : ["l", "r"];
  const target = side === "l" ? t("왼손") : side === "r" ? t("오른손") : t("양손");
  const shape = (base: UltimateRigPose, value: HandShape) => sides.reduce<UltimateRigPose>((next, hand) => applyHandShape(next, hand, value, limitJoints), base);
  const grip = Math.round(sides.reduce((sum, hand) => sum + handGrip(pose, hand), 0) / sides.length * 100);
  return <Card id="hand-shape-title" title={t("손 모양")} aside={t("대상: {0}", t(target))}>
    <div role="group" aria-label={t("{0} 손 모양", t(target))} className="flex flex-wrap gap-2">
      {HAND_SHAPES.map((preset) => (
        <Button variant="secondary" size="sm" key={preset.id} type="button"
          onClick={() => onChange(shape(pose, preset.shape), t("{0}에 '{1}' 모양을 적용했어요", t(target), t(preset.label)))}>{t(preset.label)}</Button>
      ))}
    </div>
    <label className="grid grid-cols-[2.5rem_1fr_2.5rem] items-center gap-2 text-xs">
      <span className="text-[var(--muted)]">{t("쥐기")}</span>
      <input type="range" aria-label={t("{0} 쥐기 정도", t(target))} aria-valuetext={`${grip}%`} className="w-full accent-[var(--accent)]" min={0} max={100} step={1} value={grip}
        onChange={(event) => onChange(shape(pose, gripShape(Number(event.target.value) / 100)))} />
      <output className="text-right font-mono tabular-nums text-[var(--muted)]">{grip}%</output>
    </label>
    <p className="text-[11px] text-[var(--muted)]">{t("손목이나 손가락을 고르면 그 손만 바뀌어요.")}</p>
  </Card>;
}

/** 포즈 도구: mirror one side onto the other, flip, copy and paste, reset to the standing pose. */
export function PoseToolsCard({ pose, clipboard, onCopy, onChange }: {
  pose: UltimateRigPose;
  /** A pose copied in this visit (editor state, not saved). */
  clipboard: UltimateRigPose | null;
  onCopy: (pose: UltimateRigPose) => void;
  onChange: (pose: UltimateRigPose, message?: string) => void;
}) {
  const t = useT();
  return <Card id="pose-tools-title" title={t("포즈 도구")} aside={t("왼쪽·오른쪽은 인물 기준")}>
    <div role="group" aria-label={t("포즈 도구")} className="flex flex-wrap gap-2">
      <Button variant="secondary" size="sm" type="button"  title={t("인물의 왼쪽 팔·다리·손 자세를 오른쪽에 대칭으로 복사해요")}
        onClick={() => onChange(copySide(pose, "l"), t("왼쪽 자세를 오른쪽에 복사했어요"))}>{t("왼쪽 → 오른쪽")}</Button>
      <Button variant="secondary" size="sm" type="button"  title={t("인물의 오른쪽 팔·다리·손 자세를 왼쪽에 대칭으로 복사해요")}
        onClick={() => onChange(copySide(pose, "r"), t("오른쪽 자세를 왼쪽에 복사했어요"))}>{t("오른쪽 → 왼쪽")}</Button>
      <Button variant="secondary" size="sm" type="button"  title={t("자세 전체를 거울에 비친 것처럼 좌우로 뒤집어요")}
        onClick={() => onChange(flipPose(pose), t("좌우를 뒤집었어요"))}>{t("좌우 뒤집기")}</Button>
      <Button variant="secondary" size="sm" type="button"  title={t("지금 인물의 자세를 복사해요")}
        onClick={() => onCopy(structuredClone(pose))}>{t("포즈 복사")}</Button>
      <Button variant="secondary" size="sm" type="button"  disabled={!clipboard} title={clipboard ? t("복사한 자세를 지금 인물에 붙여넣어요") : t("먼저 포즈를 복사하세요")}
        onClick={() => { if (clipboard) onChange(structuredClone(clipboard), t("포즈를 붙여넣었어요")); }}>{t("붙여넣기")}</Button>
      <Button variant="secondary" size="sm" type="button"  title={t("팔을 내린 기본 서기 자세로 돌아가요")}
        onClick={() => onChange(basePose(), t("기본 서기 자세로 되돌렸어요"))}>{t("전체 초기화")}</Button>
    </div>
  </Card>;
}
