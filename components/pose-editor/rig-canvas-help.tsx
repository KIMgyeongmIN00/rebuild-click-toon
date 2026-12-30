"use client";

import { useT } from "@/lib/i18n/client";
import { useState, type ReactNode } from "react";
import { HelpCircle, SlidersHorizontal, X } from "lucide-react";
import { ToolbarButton } from "./toolbar-button";
import { Button } from "@/components/ui/button";

type RigCanvasHelpProps = {
  controlsVisible?: boolean;
  /** Extra toolbar buttons shown first, such as undo and redo. */
  leading?: ReactNode;
  /** Extra toolbar buttons shown last, such as the result view toggle. */
  trailing?: ReactNode;
  showPoints: boolean;
  ikDragging: boolean;
  limitJoints: boolean;
  onShowPointsChange: (value: boolean) => void;
  onIkDraggingChange: (value: boolean) => void;
  onLimitJointsChange: (value: boolean) => void;
};

/** Place inside a position-relative canvas container; the surrounding overlay passes pointer events through. */
export function RigCanvasHelp({
  controlsVisible = true, leading, trailing, showPoints, ikDragging, limitJoints,
  onShowPointsChange, onIkDraggingChange, onLimitJointsChange,
}: RigCanvasHelpProps) {
  const t = useT();
  const [panel, setPanel] = useState<"help" | "settings" | null>(null);

  return (
    <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-2 text-[var(--foreground)] sm:inset-x-4 sm:top-4">
      <div className="pointer-events-auto flex flex-wrap gap-2">
        {leading}
        {controlsVisible && <ToolbarButton label={t("조작 안내")} icon={<HelpCircle size={16} aria-hidden="true" />} aria-expanded={panel === "help"} onClick={() => setPanel(panel === "help" ? null : "help")} />}
        {controlsVisible && <ToolbarButton label={t("간편 설정")} icon={<SlidersHorizontal size={16} aria-hidden="true" />} aria-expanded={panel === "settings"} onClick={() => setPanel(panel === "settings" ? null : "settings")} />}
        {trailing}
      </div>
      {controlsVisible && panel && <section aria-label={panel === "help" ? t("캔버스 조작 안내") : t("캔버스 간편 설정")} className="pointer-events-auto max-h-[min(55vh,380px)] w-[min(290px,100%)] overflow-y-auto rounded-lg border border-[var(--surface)]/80 bg-[var(--surface)]/95 p-4 shadow-lg backdrop-blur-sm">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">{panel === "help" ? t("포즈 조작 가이드") : t("간편 설정")}</h2>
          <Button variant="ghost" size="iconSm" type="button" aria-label={t("패널 닫기")} onClick={() => setPanel(null)} className="[&_svg]:size-4"><X size={16} aria-hidden="true" /></Button>
        </div>
        {panel === "help" ? <div className="space-y-3 text-xs leading-relaxed text-[var(--muted)]">
          <p><strong className="text-[var(--foreground)]">{t("손·발 점")}</strong><br />{ikDragging ? t("드래그하여 원하는 위치로 움직여요. 목표점에 닿지 않을 수 있어요.") : t("손·발 점 드래그가 꺼져 있어요. 점을 선택하고 링으로 회전해요.")}</p>
          <p><strong className="text-[var(--foreground)]">{t("다른 관절 점")}</strong><br />{t("클릭하여 관절을 선택한 뒤 둥근 링을 드래그해 회전해요.")}</p>
          <p>{t("선택한 관절의 링은 고정돼요. 빈 공간을 클릭하거나 Esc를 누르면 선택이 해제돼요.")}</p>
          <p><strong className="text-[var(--foreground)]">{t("색상별 회전 링")}</strong><br /><span className="text-[var(--axis-x)]">{t("X 빨강")}</span> · <span className="text-[var(--axis-y)]">{t("Y 초록")}</span> · <span className="text-[var(--axis-z)]">{t("Z 파랑")}</span><br />{limitJoints ? t("잠긴 축은 표시되지 않아요.") : t("관절 제한이 꺼져 모든 축을 표시해요.")}</p>
          <p><strong className="text-[var(--foreground)]">{t("시점 조작")}</strong><br />{t("빈 공간을 드래그해 화면을 돌리고 스크롤로 확대·축소해요.")}</p>
        </div> : <div className="space-y-3 text-xs">
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={showPoints} onChange={(event) => onShowPointsChange(event.target.checked)} />{t("관절 점 상시 표시")}</label>
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={ikDragging} onChange={(event) => onIkDraggingChange(event.target.checked)} />{t("손·발 점 드래그")}</label>
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={limitJoints} onChange={(event) => onLimitJointsChange(event.target.checked)} />{t("관절 회전 제한 적용")}</label>
          {!limitJoints && <p className="rounded-lg bg-[var(--warning)]/10 p-2 leading-relaxed text-[var(--warning)]">{t("제한을 끄면 관절이 부자연스럽게 꺾일 수 있어요. 앉는 깊이는 별도의 안전 범위를 유지해요.")}</p>}
        </div>}
      </section>}
    </div>
  );
}
