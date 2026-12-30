"use client";

import { useT } from "@/lib/i18n/client";
import { useState, type ReactNode } from "react";
import { Camera, Frame, Lightbulb } from "lucide-react";
import { FigureControls, type EditMode } from "@/components/pose-editor/figure-controls";
import { UltimateFigureControls } from "@/components/pose-editor/ultimate-figure-controls";
import { DistortionPanel } from "@/components/pose-editor/distortion-panel";
import { CanvasSizeSelector } from "@/components/pose-editor/canvas-size";
import { LightPad2D } from "@/components/pose-editor/light-pad";
import { LightPresets } from "./light-presets";
import { MannequinPanel, type MannequinPanelProps } from "./mannequin-panel";
import type { FigureTransformPatch } from "@/components/pose-editor/scene";
import type { CanvasAspect, Figure, PoseState } from "@/types/pose";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";

const INNER_TABS = [{ id: "mannequin", label: "마네킹" }, { id: "camera", label: "카메라" }] as const;
type InnerTab = (typeof INNER_TABS)[number]["id"];

type Props = {
  pose: PoseState;
  selectedFigure: Figure | null;
  figureLabels: Record<string, string>;
  onSelectFigure: (figureId: string) => void;
  onTransformFigure: (figureId: string, patch: FigureTransformPatch) => void;
  onScaleChange: (scale: number) => void;
  onHeightChange: (y: number) => void;
  onResetPlacement: () => void;
  /** Legacy figures only: the old rig's edit mode. */
  editMode: EditMode;
  onEditModeChange: (mode: EditMode) => void;
  /** Legacy figures only: switch the selected figure to the new rig. */
  onConvertFigure: () => void;
  /** Scene settings outside the figures: distortion, aspect, light. */
  onSceneChange: (patch: Partial<Pick<PoseState, "distortion" | "aspect" | "light2d">>) => void;
  /** The raw canvas capture, for the distortion preview. */
  capture: () => string;
  /** The selected new-rig figure's joint editing (마네킹 tab). */
  mannequin: Omit<MannequinPanelProps, "pose">;
  /** Development-only tools shown first. */
  debug?: ReactNode;
};

/**
 * 세부조정 tab (개발 전달 v1.1 §7·8): the figure to edit, then 마네킹 (body map, joint card,
 * hand and pose tools) and 카메라 (placement, lens distortion, aspect, light) inner tabs.
 */
export function AdjustTab({
  pose, selectedFigure, figureLabels, onSelectFigure, onTransformFigure, onScaleChange, onHeightChange, onResetPlacement,
  editMode, onEditModeChange, onConvertFigure, onSceneChange, capture, mannequin, debug,
}: Props) {
  const t = useT();
  const [inner, setInner] = useState<InnerTab>("mannequin");
  const selectedFigureId = selectedFigure?.id ?? null;
  return <div className="space-y-4">
    {debug}
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("편집할 인물")}>
      {pose.figures.map((figure, index) => (
        <ChoiceButton look="chip" selected={figure.id === selectedFigureId} key={figure.id} type="button" role="radio" aria-checked={figure.id === selectedFigureId} onClick={() => onSelectFigure(figure.id)}
          >
          {figureLabels[figure.id] ?? t("피규어 {0}", index + 1)}
        </ChoiceButton>
      ))}
    </div>
    <div role="tablist" aria-label={t("세부조정 메뉴")} className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-2)] p-1">
      {INNER_TABS.map(({ id, label }) => (
        <ChoiceButton look="tab" selected={inner === id} key={id} type="button" role="tab" id={`adjust-tab-${id}`} aria-selected={inner === id} aria-controls={`adjust-panel-${id}`} onClick={() => setInner(id)}
          >
          {t(label)}
        </ChoiceButton>
      ))}
    </div>
    <section role="tabpanel" id="adjust-panel-mannequin" aria-labelledby="adjust-tab-mannequin" hidden={inner !== "mannequin"}>
      {selectedFigure?.ultimateRigPose
        ? <MannequinPanel pose={selectedFigure.ultimateRigPose} {...mannequin} />
        : <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-xs">
          <p className="text-[var(--muted)]">{t("이 인물은 이전 모델이라 바디맵과 관절 카드를 쓸 수 없어요. 새 모델로 바꾸면 쓸 수 있어요.")}</p>
          {selectedFigure && <Button variant="secondary" size="sm" type="button"  onClick={onConvertFigure}>{t("선택 인물을 새 모델로 전환")}</Button>}
        </div>}
    </section>
    <section role="tabpanel" id="adjust-panel-camera" aria-labelledby="adjust-tab-camera" hidden={inner !== "camera"} className="space-y-5">
      <section aria-label={t("인물 배치")} className="space-y-3">
        <h2 className="text-sm font-semibold">{t("인물 배치")}</h2>
        {selectedFigure?.ultimateRigPose ? <UltimateFigureControls
          figure={selectedFigure}
          onTransform={(patch) => onTransformFigure(selectedFigure.id, patch)}
          onScaleChange={onScaleChange}
          onReset={onResetPlacement}
        /> : <FigureControls
          figure={selectedFigure}
          mode={editMode}
          onModeChange={onEditModeChange}
          onScaleChange={onScaleChange}
          onHeightChange={onHeightChange}
          onResetPlacement={onResetPlacement}
        />}
      </section>
      <section aria-label={t("렌즈 왜곡")} className="space-y-2">
        <h2 className="flex items-center gap-1 text-sm font-semibold"><Camera size={15} aria-hidden="true" /> {t("렌즈 왜곡")}</h2>
        <DistortionPanel value={pose.distortion} onChange={(distortion) => onSceneChange({ distortion })} capture={capture} />
      </section>
      <section aria-label={t("비율")} className="space-y-2">
        <h2 className="flex items-center gap-1 text-sm font-semibold"><Frame size={15} aria-hidden="true" /> {t("비율")}</h2>
        <CanvasSizeSelector value={pose.aspect} onChange={(aspect: CanvasAspect) => onSceneChange({ aspect })} />
      </section>
      <section aria-label={t("조명")} className="space-y-2">
        <h2 className="flex items-center gap-1 text-sm font-semibold"><Lightbulb size={15} aria-hidden="true" /> {t("조명")}</h2>
        <LightPresets light={pose.light2d} disabled={pose.renderMode === "sketch"} onChange={(light2d) => onSceneChange({ light2d })} />
        <LightPad2D
          light={pose.light2d}
          onChange={(light2d) => onSceneChange({ light2d })}
          disabled={pose.renderMode === "sketch"}
          disabledNote={t("선화에서는 조명이 결과물에 적용되지 않아요. 아래 그림 설정에서 흑백이나 컬러를 고르면 적용돼요.")}
        />
      </section>
    </section>
  </div>;
}
