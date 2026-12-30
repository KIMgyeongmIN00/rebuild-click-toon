"use client";

import { useT } from "@/lib/i18n/client";
import { useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { ChevronsLeftRight, Eye, EyeOff, ImagePlus, Redo2, Undo2 } from "lucide-react";
import { ToolbarButton } from "@/components/pose-editor/toolbar-button";
import { CanvasToolbar } from "./canvas-toolbar";
import { dragsPoints, effectiveGizmo, gizmoCursor, GizmoBar, useGizmoKeys, type GizmoMode } from "./gizmo-bar";
import { JointOverlay, type OverlayLink } from "./joint-overlay";
import { MannequinLoadingNote } from "./workshop-loading";
import { imageFileFrom } from "@/lib/ui/image-file";
import type { CameraAccess, CaptureScene, FigureTransformPatch } from "@/components/pose-editor/scene";
import { controlJoint } from "@/lib/pose/ultimate-rig-controls-map";
import type { FigurePins, PinMap } from "@/lib/pose/ultimate-rig-pins";
import { CANVAS_SIZES, type FigureMode, type PoseState, type Selection } from "@/types/pose";

const PoseScene = dynamic(
  () => import("@/components/pose-editor/scene").then((m) => m.PoseScene),
  { ssr: false },
);

export type WorkshopResultView = {
  url: string | null;
  /** The latest result was made for the current aspect, so it can be laid over the frame. */
  matchesAspect: boolean;
  visible: boolean;
  onToggle: () => void;
  /** Canvas input while the result shows: the user went back to the scene. */
  onHide: () => void;
  /** Result actions (retry, download, rate), shown while the result is visible. */
  toolbar: ReactNode;
  /** The rating question beside the result, or null. */
  rating: ReactNode;
};

type Props = {
  pose: PoseState;
  selection: Selection | null;
  figureMode: FigureMode;
  boneEditing: boolean;
  onSelect: (selection: Selection | null) => void;
  onRotateBone: (figureId: string, bone: string, rotation: [number, number, number]) => void;
  onTransformFigure: (figureId: string, patch: FigureTransformPatch) => void;
  registerCapture: (fn: CaptureScene) => void;
  registerCamera: (access: CameraAccess) => void;
  figureLabels: Record<string, string>;
  pickedFigureId: string | null;
  onPickFigure: (figureId: string | null) => void;
  showPoints: boolean;
  /** 손가락 점: every knuckle point on both hands (otherwise only the selected hand's). */
  showFingerPoints: boolean;
  /** IK (hands and feet drag their limb, pins act) or FK (rotation only, the hips still move): the bar's chip. */
  ikDragging: boolean;
  limitJoints: boolean;
  onShowPointsChange: (value: boolean) => void;
  onShowFingerPointsChange: (value: boolean) => void;
  onIkDraggingChange: (value: boolean) => void;
  onLimitJointsChange: (value: boolean) => void;
  /** Q/W/E, editor state of the page (the joint card follows it). */
  gizmo: GizmoMode;
  onGizmoChange: (mode: GizmoMode) => void;
  pins: PinMap;
  onPinsChange: (figureId: string, pins: FigurePins) => void;
  /** Shared with the joint card (position fields, pins). */
  link: OverlayLink;
  /** A 3D drag starts or ends (one undo step per drag). */
  onGesture: (active: boolean) => void;
  history: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean };
  /** Opens the photo pose flow, with a file when one was dropped. */
  onPhotoRequest: (file?: File) => void;
  result: WorkshopResultView;
};

/** The workroom's center: 3D scene, output frame, result overlay and the canvas toolbar. */
export function WorkshopCanvas({
  pose, selection, figureMode, boneEditing, onSelect, onRotateBone, onTransformFigure, registerCapture, registerCamera,
  figureLabels, pickedFigureId, onPickFigure, showPoints, showFingerPoints, ikDragging, limitJoints, onShowPointsChange,
  onShowFingerPointsChange, onIkDraggingChange, onLimitJointsChange, history, onPhotoRequest, result,
  gizmo, onGizmoChange: setGizmo, pins, onPinsChange, link: overlay, onGesture,
}: Props) {
  const t = useT();
  // False from the first paint until the mannequins stand in the scene (3D code, then a 1.7 MB model).
  const [sceneReady, setSceneReady] = useState(false);
  const [rigHint, setRigHint] = useState<string | null>(null);
  // A drag that cannot reach: "팔" or "다리" while it misses (the note above the bar, in red).
  const [reachMiss, setReachMiss] = useState<string | null>(null);
  const aspect = pose.aspect;
  const dims = CANVAS_SIZES[aspect];
  const arNum = dims.w / dims.h;
  const resultVisible = result.visible;
  const controlsVisible = !resultVisible && pose.figures.some((figure) => !!figure.ultimateRigPose);

  // Q/W/E (editor state, never saved). The bar shows whenever a new-rig figure is on screen.
  // A joint point is hovered, pressed or dragged: its own label shows by it, so the bottom line steps aside.
  const [pointActive, setPointActive] = useState(false);
  const ultimate = pose.figures.filter((figure) => figure.ultimateRigPose);
  const selectedFigure = selection && ultimate.find((figure) => figure.id === selection.figureId);
  const joint = selectedFigure ? controlJoint(selection?.bone)?.id ?? null : null;
  // Points are drawn for the selected new-rig figure, or the only one when nothing is selected (joint-overlay).
  const hasPoints = !!selectedFigure || (!selection && ultimate.length === 1);
  const activeGizmo = effectiveGizmo(gizmo, joint, ikDragging);
  useGizmoKeys(controlsVisible, setGizmo);
  // Only passing feedback takes the line above the bar: a miss while dragging, else a scene hint
  // (figure move ring, ring hover). What each mode does lives in the bar's tooltips.
  const missHint = reachMiss && controlsVisible ? { text: reachMiss === "팔" ? t("팔이 닿지 않아요 · 몸을 옮기거나 고정을 풀어 보세요") : t("다리가 닿지 않아요 · 몸을 옮기거나 고정을 풀어 보세요"), danger: true } : null;
  const hint: { text: string; danger?: boolean } | null = missHint ?? (rigHint ? { text: rigHint } : null);

  // Pointer or wheel on the canvas (outside the result buttons) means the user is
  // moving the mannequin or the camera: hide the result.
  function hideResultOnCanvasInput(event: React.SyntheticEvent) {
    if (!resultVisible) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, [data-result-ui]")) return;
    result.onHide();
  }

  return (
    <div className="flex min-h-[55vh] flex-col overflow-hidden rounded-lg bg-[var(--canvas-surround)]">
      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden p-4"
        style={{ containerType: "size" }}
        onPointerDownCapture={hideResultOnCanvasInput}
        onWheelCapture={hideResultOnCanvasInput}
        onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
        onDrop={(event) => {
          const file = imageFileFrom(event.dataTransfer);
          if (!file) return;
          event.preventDefault();
          onPhotoRequest(file);
        }}
      >
        {/* The scene's own background colour (scene.tsx): it shows until the first 3D frame is drawn. */}
        <div className="relative h-full w-full overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--canvas-surround)]" style={controlsVisible && !resultVisible ? { cursor: gizmoCursor(activeGizmo) } : undefined} data-gizmo-cursor={activeGizmo}>
          <JointOverlay pose={pose} selection={selection} onSelect={onSelect} onRotateBone={onRotateBone} onTransformFigure={onTransformFigure} active={!resultVisible}
            showPoints={showPoints} showFingerPoints={showFingerPoints} canDrag={dragsPoints(gizmo)} ik={ikDragging} limitJoints={limitJoints}
            moveMode={gizmo === "move"} pins={pins} onPinsChange={onPinsChange} onReachMiss={setReachMiss} onPointActive={setPointActive} link={overlay}>
            <PoseScene
              pose={pose}
              selection={selection}
              figureMode={figureMode}
              boneEditing={boneEditing}
              onSelect={onSelect}
              onRotateBone={onRotateBone}
              onTransformFigure={onTransformFigure}
              registerCapture={registerCapture}
              showPoints={showPoints}
              ikDragging={ikDragging}
              limitJoints={limitJoints}
              jointRings={activeGizmo === "rotate"}
              onHint={setRigHint}
              figureLabels={resultVisible ? undefined : figureLabels}
              pickedFigureId={pickedFigureId}
              registerCamera={registerCamera}
              onPickFigure={onPickFigure}
              onFrame={overlay.onFrame}
              pointerBlocked={overlay.pointerBlocked}
              onGesture={onGesture}
              onReady={setSceneReady}
            />
          </JointOverlay>
          {!sceneReady && !resultVisible && <MannequinLoadingNote />}
          <div
            aria-label={t("출력 프레임 {0}", aspect)}
            className={`pointer-events-none absolute left-1/2 top-1/2 z-[1] -translate-x-1/2 -translate-y-1/2 border border-[var(--surface)]/80 transition-shadow ${resultVisible ? "shadow-[0_0_0_9999px_color-mix(in_srgb,var(--stage)_82%,transparent)]" : "shadow-[0_0_0_9999px_color-mix(in_srgb,var(--stage)_16%,transparent)]"}`}
            style={{ width: `min(100cqw, calc(100cqh * ${arNum}))`, height: `min(100cqh, calc(100cqw / ${arNum}))` }}
          >
            {resultVisible && result.url && <ResultCompare key={result.url} url={result.url} frameRatio={arNum} />}
          </div>
          <CanvasToolbar leading={<>
            <ToolbarButton label={t("되돌리기 (Ctrl+Z)")} icon={<Undo2 size={16} aria-hidden="true" />} onClick={history.undo} disabled={!history.canUndo} />
            <ToolbarButton label={t("다시 실행 (Ctrl+Y)")} icon={<Redo2 size={16} aria-hidden="true" />} onClick={history.redo} disabled={!history.canRedo} />
            <ToolbarButton strong label={t("사진에서 자세 가져오기 (Ctrl+V)")} icon={<ImagePlus size={16} aria-hidden="true" />} onClick={() => onPhotoRequest()} />
          </>} trailing={
            <ToolbarButton data-result-ui label={!result.url ? t("결과 없음") : !result.matchesAspect ? t("결과와 비율이 달라요") : resultVisible ? t("결과 보기 켜짐") : t("결과 보기 꺼짐")}
              icon={resultVisible ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
              aria-pressed={resultVisible} disabled={!result.matchesAspect} onClick={result.onToggle}
              className={resultVisible ? "!border-[var(--accent)] !bg-[var(--accent)] !text-[var(--accent-fg)]" : ""} />
          } controlsVisible={controlsVisible} showPoints={showPoints} showFingerPoints={showFingerPoints} ikDragging={ikDragging} limitJoints={limitJoints} onShowPointsChange={onShowPointsChange} onShowFingerPointsChange={onShowFingerPointsChange} onLimitJointsChange={onLimitJointsChange} />
          {/*
            Bottom center: the Q/W/E bar, fixed in place. Its buttons explain themselves in tooltips
            above it; nothing about the mode stays on the canvas. The line above the bar is only
            passing feedback (a reach miss in red, a scene hint on PC), out of the bar's flow (it never
            moves the bar), passing the pointer through, and stepping aside while a point is hovered or
            dragged (the point has its own label) unless it is the miss. DOM, never captured.
          */}
          {!resultVisible && (controlsVisible || hint) && <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex justify-center sm:bottom-4">
            <div className="relative flex max-w-full justify-center">
              {hint && <div role="status" data-canvas-hint="" data-reach-miss={hint.danger ? "" : undefined}
                className={`${controlsVisible ? "absolute bottom-full left-1/2 mb-2 -translate-x-1/2" : ""} w-max max-w-[calc(100cqw-1.5rem)] text-xs transition-opacity ${pointActive && !hint.danger ? "opacity-0" : ""} ${hint.danger
                  ? "rounded-md border border-[var(--danger)] bg-[var(--surface)] px-3 py-1 font-medium text-[var(--danger)] shadow-md"
                  : "rounded-full bg-[var(--foreground)]/90 px-3 py-1 text-[var(--on-dark)] max-sm:hidden"}`}>
                <span className="block truncate">{t(hint.text)}</span>
                {hint.danger && controlsVisible && <span aria-hidden="true" className="absolute left-1/2 top-full -translate-x-1/2 border-x-[6px] border-t-[6px] border-x-transparent border-t-[var(--danger)]" />}
              </div>}
              {controlsVisible && <GizmoBar active={gizmo} onChange={setGizmo} ik={ikDragging} onIkChange={onIkDraggingChange} joint={joint} hasPoints={hasPoints} />}
            </div>
          </div>}
          {resultVisible && result.url && result.toolbar}
          {resultVisible && result.url && result.rating}
        </div>
      </div>
    </div>
  );
}

/**
 * The result laid over the output frame with a compare handle: the pose shows left of it,
 * the result right of it (0 = whole result). Keyed by the result, so a new one starts over.
 */
function ResultCompare({ url, frameRatio }: { url: string; frameRatio: number }) {
  const t = useT();
  const [comparePercent, setComparePercent] = useState(0);
  const compareRef = useRef<HTMLDivElement>(null);
  const comparing = useRef(false);
  // width / height of the result picture; it can differ a little from the output frame.
  const [resultRatio, setResultRatio] = useState<number | null>(null);
  function moveCompare(clientX: number) {
    const rect = compareRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    setComparePercent(Math.round(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100))));
  }
  // The compare area is the picture itself (fitted inside the frame), so the handle sits on the
  // picture's edge. Pressing anywhere on it moves the split; it never reaches the 3D canvas.
  const frameW = `min(100cqw, 100cqh * ${frameRatio})`, frameH = `min(100cqh, 100cqw / ${frameRatio})`;
  const ratio = resultRatio ?? frameRatio;
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div ref={compareRef} data-result-ui className="pointer-events-auto relative cursor-ew-resize touch-none select-none"
        style={{ width: `min(${frameW}, ${frameH} * ${ratio})`, height: `min(${frameH}, ${frameW} / ${ratio})` }}
        onPointerDown={(event) => { comparing.current = true; event.currentTarget.setPointerCapture(event.pointerId); moveCompare(event.clientX); }}
        onPointerMove={(event) => { if (comparing.current) moveCompare(event.clientX); }}
        onPointerUp={() => { comparing.current = false; }}
        onPointerCancel={() => { comparing.current = false; }}
        onWheel={(event) => event.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element -- signed result URL */}
        <img src={url} alt={t("생성 결과")} draggable={false} className="h-full w-full object-cover"
          onLoad={(event) => { const image = event.currentTarget; if (image.naturalWidth && image.naturalHeight) setResultRatio(image.naturalWidth / image.naturalHeight); }}
          style={{ clipPath: `inset(0 0 0 ${comparePercent}%)` }} />
        {/* Compare handle: the pose shows left of it, the result right of it. */}
        <div role="slider" tabIndex={0} aria-label={t("포즈와 결과 비교")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={comparePercent}
          aria-valuetext={t("왼쪽 포즈 {0}% · 오른쪽 결과 {1}%", comparePercent, 100 - comparePercent)}
          className="absolute inset-y-0 z-[2] -ml-4 flex w-8 justify-center outline-none focus-visible:[&>span:last-child]:ring-2 focus-visible:[&>span:last-child]:ring-[var(--surface)]"
          style={{ left: `${comparePercent}%` }}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") { event.preventDefault(); setComparePercent((value) => Math.max(0, value - 5)); }
            else if (event.key === "ArrowRight") { event.preventDefault(); setComparePercent((value) => Math.min(100, value + 5)); }
          }}>
          <span aria-hidden="true" className="h-full w-0.5 bg-[var(--surface)] shadow-[0_0_4px_color-mix(in_srgb,var(--stage)_50%,transparent)]" />
          <span aria-hidden="true" title={t("좌우로 끌어 포즈와 결과 비교")} className="absolute top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[var(--surface)] bg-[var(--accent)] text-[var(--accent-fg)] shadow-lg">
            <ChevronsLeftRight size={16} />
          </span>
        </div>
      </div>
    </div>
  );
}
