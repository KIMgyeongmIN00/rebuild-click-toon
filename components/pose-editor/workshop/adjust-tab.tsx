"use client";

import type { ReactNode } from "react";
import { Camera, Frame, Lightbulb } from "lucide-react";
import { FigureControls, type EditMode } from "@/components/pose-editor/figure-controls";
import { UltimateFigureControls } from "@/components/pose-editor/ultimate-figure-controls";
import { DistortionPanel } from "@/components/pose-editor/distortion-panel";
import { CanvasSizeSelector } from "@/components/pose-editor/canvas-size";
import { LightPad2D } from "@/components/pose-editor/light-pad";
import { LightPresets } from "./light-presets";
import type { FigureTransformPatch } from "@/components/pose-editor/scene";
import type { CanvasAspect, Figure, PoseState } from "@/types/pose";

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
  /** Development-only tools shown first. */
  debug?: ReactNode;
};

/** 세부조정 tab: figure placement, lens distortion, aspect and light. */
export function AdjustTab({
  pose, selectedFigure, figureLabels, onSelectFigure, onTransformFigure, onScaleChange, onHeightChange, onResetPlacement,
  editMode, onEditModeChange, onConvertFigure, onSceneChange, capture, debug,
}: Props) {
  const selectedFigureId = selectedFigure?.id ?? null;
  return <>
    {debug}
    <section aria-label="인물 배치" className="space-y-3">
      <h2 className="text-sm font-semibold">인물 배치</h2>
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="배치할 피규어">
        {pose.figures.map((figure, index) => (
          <button key={figure.id} type="button" role="radio" aria-checked={figure.id === selectedFigureId} onClick={() => onSelectFigure(figure.id)}
            className={`rounded-full px-3 py-2 text-xs transition ${figure.id === selectedFigureId ? "bg-[var(--accent)] font-semibold text-[var(--accent-fg)]" : "bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--foreground)]"}`}>
            {figureLabels[figure.id] ?? `피규어 ${index + 1}`}
          </button>
        ))}
      </div>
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
      {selectedFigure && !selectedFigure.ultimateRigPose && <button type="button" className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs hover:bg-[var(--accent)]/15" onClick={onConvertFigure}>선택 인물을 새 모델로 전환</button>}
    </section>
    <section aria-label="렌즈 왜곡" className="space-y-2">
      <h2 className="flex items-center gap-1 text-sm font-semibold"><Camera size={15} aria-hidden="true" /> 렌즈 왜곡</h2>
      <DistortionPanel value={pose.distortion} onChange={(distortion) => onSceneChange({ distortion })} capture={capture} />
    </section>
    <section aria-label="비율" className="space-y-2">
      <h2 className="flex items-center gap-1 text-sm font-semibold"><Frame size={15} aria-hidden="true" /> 비율</h2>
      <CanvasSizeSelector value={pose.aspect} onChange={(aspect: CanvasAspect) => onSceneChange({ aspect })} />
    </section>
    <section aria-label="조명" className="space-y-2">
      <h2 className="flex items-center gap-1 text-sm font-semibold"><Lightbulb size={15} aria-hidden="true" /> 조명</h2>
      <LightPresets light={pose.light2d} disabled={pose.renderMode === "sketch"} onChange={(light2d) => onSceneChange({ light2d })} />
      <LightPad2D
        light={pose.light2d}
        onChange={(light2d) => onSceneChange({ light2d })}
        disabled={pose.renderMode === "sketch"}
        disabledNote="선화에서는 조명이 결과물에 적용되지 않아요. 아래 이미지 생성 설정에서 흑백이나 컬러를 고르면 적용돼요."
      />
    </section>
  </>;
}
