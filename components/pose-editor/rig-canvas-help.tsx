"use client";

import { useState, type ReactNode } from "react";
import { HelpCircle, Maximize2, Minimize2, SlidersHorizontal, X } from "lucide-react";
import { useWorkspaceDisplay } from "@/components/workspace-layout";

type RigCanvasHelpProps = {
  controlsVisible?: boolean;
  /** Extra toolbar buttons shown first, such as undo and redo. */
  leading?: ReactNode;
  showPoints: boolean;
  ikDragging: boolean;
  limitJoints: boolean;
  onShowPointsChange: (value: boolean) => void;
  onIkDraggingChange: (value: boolean) => void;
  onLimitJointsChange: (value: boolean) => void;
};

/** Place inside a position-relative canvas container; the surrounding overlay passes pointer events through. */
export function RigCanvasHelp({
  controlsVisible = true, leading, showPoints, ikDragging, limitJoints,
  onShowPointsChange, onIkDraggingChange, onLimitJointsChange,
}: RigCanvasHelpProps) {
  const [panel, setPanel] = useState<"help" | "settings" | null>(null);
  const display = useWorkspaceDisplay();

  return (
    <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-2 text-[#403a43] sm:inset-x-4 sm:top-4">
      <div className="pointer-events-auto flex flex-wrap gap-2">
        {leading}
        {controlsVisible && <button type="button" aria-expanded={panel === "help"} onClick={() => setPanel(panel === "help" ? null : "help")} className="flex items-center gap-1.5 rounded-full border border-white/80 bg-white/90 px-3 py-2 text-xs font-medium shadow-sm backdrop-blur-sm hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756487]">
          <HelpCircle size={15} aria-hidden="true" /> 조작 안내
        </button>}
        {controlsVisible && <button type="button" aria-expanded={panel === "settings"} onClick={() => setPanel(panel === "settings" ? null : "settings")} className="flex items-center gap-1.5 rounded-full border border-white/80 bg-white/90 px-3 py-2 text-xs font-medium shadow-sm backdrop-blur-sm hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756487]">
          <SlidersHorizontal size={15} aria-hidden="true" /> 간편 설정
        </button>}
        {display && <button type="button" aria-pressed={display.expanded} onClick={display.toggle} className="flex items-center gap-1.5 rounded-full border border-white/80 bg-white/90 px-3 py-2 text-xs font-medium shadow-sm backdrop-blur-sm hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756487]">
          {display.expanded ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />} {display.expanded ? "화면 복원" : "화면 확장"}
        </button>}
      </div>
      {controlsVisible && panel && <section aria-label={panel === "help" ? "캔버스 조작 안내" : "캔버스 간편 설정"} className="pointer-events-auto max-h-[min(55vh,380px)] w-[min(290px,100%)] overflow-y-auto rounded-2xl border border-white/80 bg-[#fffcfa]/95 p-4 shadow-[0_12px_35px_rgba(69,54,72,0.14)] backdrop-blur-sm">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">{panel === "help" ? "포즈 조작 가이드" : "간편 설정"}</h2>
          <button type="button" aria-label="패널 닫기" onClick={() => setPanel(null)} className="rounded-full p-1 text-[#6e6570] hover:bg-[#ebe4ef] focus-visible:outline-2 focus-visible:outline-[#756487]"><X size={16} aria-hidden="true" /></button>
        </div>
        {panel === "help" ? <div className="space-y-3 text-xs leading-relaxed text-[#625a66]">
          <p><strong className="text-[#403a43]">손·발 점</strong><br />{ikDragging ? "드래그하여 원하는 위치로 움직여요. 목표점에 닿지 않을 수 있어요." : "손·발 점 드래그가 꺼져 있어요. 점을 선택하고 링으로 회전해요."}</p>
          <p><strong className="text-[#403a43]">다른 관절 점</strong><br />클릭하여 관절을 선택한 뒤 둥근 링을 드래그해 회전해요.</p>
          <p>선택한 관절의 링은 고정돼요. 빈 공간을 클릭하거나 Esc를 누르면 선택이 해제돼요.</p>
          <p><strong className="text-[#403a43]">색상별 회전 링</strong><br /><span className="text-[#b44e56]">X 빨강</span> · <span className="text-[#447c58]">Y 초록</span> · <span className="text-[#5268ab]">Z 파랑</span><br />{limitJoints ? "잠긴 축은 표시되지 않아요." : "관절 제한이 꺼져 모든 축을 표시해요."}</p>
          <p><strong className="text-[#403a43]">시점 조작</strong><br />빈 공간을 드래그해 화면을 돌리고 스크롤로 확대·축소해요.</p>
        </div> : <div className="space-y-3 text-xs">
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="h-4 w-4 accent-[#756487]" checked={showPoints} onChange={(event) => onShowPointsChange(event.target.checked)} />관절 점 상시 표시</label>
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="h-4 w-4 accent-[#756487]" checked={ikDragging} onChange={(event) => onIkDraggingChange(event.target.checked)} />손·발 점 드래그</label>
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="h-4 w-4 accent-[#756487]" checked={limitJoints} onChange={(event) => onLimitJointsChange(event.target.checked)} />관절 회전 제한 적용</label>
          {!limitJoints && <p className="rounded-lg bg-[#f3ecdf] p-2 leading-relaxed text-[#6b5543]">제한을 끄면 관절이 부자연스럽게 꺾일 수 있어요. 앉는 깊이는 별도의 안전 범위를 유지해요.</p>}
        </div>}
      </section>}
    </div>
  );
}
