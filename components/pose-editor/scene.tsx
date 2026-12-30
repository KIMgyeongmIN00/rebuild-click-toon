"use client";
import { useT } from "@/lib/i18n/client";
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { addAfterEffect, Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, TransformControls, Grid, Html } from "@react-three/drei";
import * as THREE from "three";
import { FigureMannequin } from "./figure-mannequin";
import { MannequinTemplate, useMannequinTemplate } from "./use-mannequin";
import { UltimateRigFigure } from "./ultimate-rig-studio";
import { solveUltimateLimbIk, type UltimateEffector } from "@/lib/pose/ultimate-rig-ik";
import { ULTIMATE_JOINTS, type UltimateJointId } from "@/lib/pose/ultimate-rig";
import { captureFrame, frameCoordinates } from "@/lib/pose/capture-frame";
import { lowerPoint, midpoint, type ScreenPoint } from "@/lib/pose/capture-snapshot";
import { BADGE_GAP, poseTopHeight } from "@/lib/pose/pose-silhouette";
import { figureColor } from "@/lib/pose/figure-colors";
import { captureSceneReady } from "./capture-readiness";
import {
  Figure,
  CANVAS_SIZES,
  FigureLayout,
  FigureMode,
  PoseState,
  Selection,
  light2dToScenePosition,
} from "@/types/pose";
import { CANVAS_SURROUND, FIGURE_MOVING } from "@/lib/pose/canvas-colors";
import { Button } from "@/components/ui/button";

// 캡처 시 피규어의 기준점을 발밑이 아니라 몸통 중앙으로 올린다 — 화면 좌우
// 판정이 안정적이고, 카메라를 내려다보게 두어도 프레임 밖으로 잘 안 나간다.
const BODY_CENTER_Y = 0.85;

/** camera: the orbit view the pixels were rendered from, read in the same tick. */
export type CaptureResult = { dataUrl: string; layout: FigureLayout[]; camera: CameraState | null };
export type CaptureScene = (figures: Figure[]) => CaptureResult | null;
/** The orbit camera's view: what "camera angle only" saves restore. */
export type CameraState = { position: [number, number, number]; target: [number, number, number]; fov: number };

export type FigureTransformPatch = {
  position?: [number, number, number];
  rotationY?: number;
};

type Props = {
  pose: PoseState;
  selection: Selection | null;
  figureMode: FigureMode;
  /** 관절 모드 여부. false면 관절 마커를 띄우지 않는다. */
  boneEditing: boolean;
  onSelect: (sel: Selection | null) => void;
  onRotateBone: (
    figureId: string,
    bone: string,
    rot: [number, number, number],
  ) => void;
  onTransformFigure: (figureId: string, patch: FigureTransformPatch) => void;
  registerCapture: (fn: CaptureScene) => void;
  showPoints: boolean;
  ikDragging: boolean;
  limitJoints: boolean;
  /** Rotation rings on the selected new-rig joint (off in the workroom's select and move modes). */
  jointRings?: boolean;
  onHint: (hint: string | null) => void;
  /** Badge text above each figure's head, by figure id. Not part of captures. */
  figureLabels?: Record<string, string>;
  /**
   * The figure picked as a whole (its badge or its slot in the sidebar). It
   * shows a move handle under its feet while no joint is selected.
   */
  pickedFigureId?: string | null;
  onPickFigure?: (figureId: string | null) => void;
  /** Lets the page read the live camera (to save it) and restore one. */
  registerCamera?: (access: CameraAccess) => void;
  /**
   * Called after every rendered frame, for DOM overlays that follow the joints
   * (the workroom's joint points and bone lines). Read positions here, never set state.
   */
  onFrame?: (frame: SceneFrame) => void;
  /** True while a DOM overlay owns the pointer: 3D handles (rings) then ignore it. */
  pointerBlocked?: () => boolean;
  /** A 3D drag (a joint ring, the floor move ring) starts or ends: the page holds its undo history so the drag is one step. */
  onGesture?: (active: boolean) => void;
  /** Whether every figure's model is in the scene (they load after the canvas appears). */
  onReady?: (ready: boolean) => void;
};
/** The rendered view: its camera, the canvas element and each figure's root object (by figure id). */
export type SceneFrame = { camera: THREE.Camera; canvas: HTMLCanvasElement; figureRoot: (figureId: string) => THREE.Object3D | null };
export type CameraAccess = { read: () => CameraState | null; restore: (state: CameraState) => void; /** The canvas's width / height. */ viewAspect: () => number | null };

export function PoseScene({
  pose,
  selection,
  figureMode,
  boneEditing,
  onSelect,
  onRotateBone,
  onTransformFigure,
  registerCapture,
  showPoints,
  ikDragging,
  limitJoints,
  jointRings = true,
  onHint,
  figureLabels,
  pickedFigureId = null,
  onPickFigure,
  registerCamera,
  onFrame,
  pointerBlocked,
  onGesture,
  onReady,
}: Props) {
  const t = useT();
  const [dragging, setDraggingState] = useState(false);
  const setDragging = useCallback((active: boolean) => { setDraggingState(active); onGesture?.(active); }, [onGesture]);
  const movingFigure = pickedFigureId && selection?.figureId === pickedFigureId && !selection.bone
    ? pose.figures.find((figure) => figure.id === pickedFigureId && figure.ultimateRigPose) ?? null : null;
  // The move hint belongs to the handle: drop it when the handle goes away.
  const movingId = movingFigure?.id ?? null;
  const shownHandle = useRef<string | null>(null);
  useEffect(() => {
    if (shownHandle.current && !movingId) onHint(null);
    shownHandle.current = movingId;
  }, [movingId, onHint]);
  // 본 참조는 반드시 피규어별로 네임스페이스를 나눈다 — 본 이름만으로 키를
  // 잡으면 두 피규어의 "head"가 서로를 덮어쓴다.
  const boneRefs = useRef(new Map<string, THREE.Object3D>());
  const figureRefs = useRef(new Map<string, THREE.Object3D>());
  const figureRigRefs = useRef(new Map<string, "legacy" | "ultimate">());

  const registerBone = useCallback(
    (figureId: string, bone: string, obj: THREE.Object3D | null) => {
      const key = `${figureId}:${bone}`;
      if (obj) boneRefs.current.set(key, obj);
      else boneRefs.current.delete(key);
    },
    [],
  );

  const registerFigureRoot = useCallback(
    (figureId: string, obj: THREE.Object3D | null, rig: "legacy" | "ultimate") => {
      if (obj) { figureRefs.current.set(figureId, obj); figureRigRefs.current.set(figureId, rig); }
      else if (figureRigRefs.current.get(figureId) === rig) { figureRefs.current.delete(figureId); figureRigRefs.current.delete(figureId); }
    },
    [],
  );

  const lightPos = light2dToScenePosition(pose.light2d);
  const hasNewRig = pose.figures.some((figure) => figure.ultimateRigPose);
  const legacyFigures = pose.figures.filter((figure) => !figure.ultimateRigPose);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !dragging && selection?.bone) onSelect({ ...selection, bone: null });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dragging, onSelect, selection]);

  return (
    <Canvas
      shadows={{ type: THREE.PCFShadowMap }}
      gl={{ preserveDrawingBuffer: true, antialias: true }}
      camera={{ position: pose.camera.position, fov: pose.camera.fov, near: 0.001 }}
      onPointerMissed={() => { onPickFigure?.(null); onSelect(selection?.bone ? { ...selection, bone: null } : null); }}
    >
      <CaptureBinder
        registerCapture={registerCapture}
        figureRefs={figureRefs}
        figureRigRefs={figureRigRefs}
        figures={pose.figures}
        aspect={CANVAS_SIZES[pose.aspect].w / CANVAS_SIZES[pose.aspect].h}
      />
      <color attach="background" args={[hasNewRig ? CANVAS_SURROUND : "#0b0b0d"]} />
      {/* Soft, even base so no part of the matte model reads as pure black */}
      <hemisphereLight args={["#ffffff", "#3a3a44", 0.85]} />
      <ambientLight intensity={hasNewRig ? 1.2 : 0.25} />
      {/* Key light follows the 2D light control */}
      <directionalLight
        position={lightPos}
        intensity={pose.light2d.intensity}
        color={pose.light2d.color}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      {/* Gentle fill from the opposite side for readability */}
      <directionalLight
        position={[-lightPos[0], lightPos[1] * 0.5 + 1, -lightPos[2]]}
        intensity={0.35}
      />

      {/* Large white floor that extends to the horizon so the grid always
          sits on solid ground, never cut off. */}
      {!hasNewRig && <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.002, 0]}
        receiveShadow
      >
        <planeGeometry args={[200, 200]} />
        <meshStandardMaterial color="#ffffff" roughness={1} metalness={0} />
      </mesh>}

      <Grid
        position={[0, 0, 0]}
        args={[12, 12]}
        cellSize={0.25}
        cellThickness={0.8}
        sectionSize={1}
        sectionThickness={1.6}
        sectionColor="#6b7280"
        cellColor="#b0b4bd"
        fadeDistance={40}
        fadeStrength={1.5}
        infiniteGrid
      />

      <Suspense fallback={null}>
        {onReady && <ReadySignal onReady={onReady} />}
        {legacyFigures.length > 0 && <MannequinFigures
          figures={legacyFigures}
          selection={selection}
          boneEditing={boneEditing}
          onSelect={onSelect}
          registerBone={registerBone}
          registerFigureRoot={registerFigureRoot}
        />}
        {pose.figures.filter((figure) => figure.ultimateRigPose).map((figure, index) => (
          <group
            key={figure.id}
            ref={(obj) => registerFigureRoot(figure.id, obj, "ultimate")}
            position={figure.position}
            rotation={[0, figure.rotationY, 0]}
            scale={figure.scale}
            onClick={(event) => { event.stopPropagation(); if (!boneEditing) onSelect({ figureId: figure.id, bone: null }); }}
          >
            <UltimateRigFigure
              pose={figure.ultimateRigPose!} x={0} index={index} figureScale={1} groundScale={figure.scale}
              tint={pose.figures.length > 1 ? figureColor(pose.figures.indexOf(figure))?.hex : undefined}
              isDragging={dragging} interactive={boneEditing} showPoints={showPoints}
              // The workroom draws its own joint points (workshop/joint-overlay.tsx); the 3D layer keeps the selected joint's rings.
              handles="selected-rings"
              selectedJoint={jointRings && selection?.figureId === figure.id ? selection.bone as UltimateJointId | null : null}
              hasLockedJoint={!!selection?.bone}
              ikDragging={ikDragging} limitJoints={limitJoints}
              onSelect={(_, joint) => onSelect({ figureId: figure.id, bone: joint })}
              onRotate={(_, joint, rotation) => onRotateBone(figure.id, joint, rotation)}
              onDragging={setDragging} onHint={onHint}
              onTargetDrag={(scene, _, joint, target) => {
                const result = solveUltimateLimbIk(scene, joint as UltimateEffector, target, 0.01, limitJoints);
                for (const [id, rotation] of Object.entries(result.rotations)) {
                  onRotateBone(figure.id, id as UltimateJointId, rotation);
                }
                return result.reached;
              }}
            />
            {figureLabels?.[figure.id] && (
              // DOM overlay: never part of the WebGL capture. Clicking it
              // selects the whole figure (not a joint) and brings up the
              // move handle; it cannot be dragged or text-selected.
              <Html position={[0, poseTopHeight(figure.ultimateRigPose!) + BADGE_GAP, 0]} center zIndexRange={[5, 0]}>
                <Button variant="plain" type="button" draggable={false}
                  onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
                  onClick={(event) => { event.stopPropagation(); onPickFigure?.(figure.id); onSelect({ figureId: figure.id, bone: null }); onHint(t("발밑 링을 끌어서 위치를 옮겨요")); }}
                  aria-pressed={movingFigure?.id === figure.id}
                  title={t("눌러서 이 인물 선택")}
                  className={`cursor-pointer select-none whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-medium text-[var(--on-dark)] transition [-webkit-user-drag:none] ${movingFigure?.id === figure.id ? "bg-[var(--figure-moving)] ring-2 ring-[var(--surface)]/80" : "bg-[var(--foreground)]/80 hover:bg-[var(--foreground)]"}`}>
                  {t(figureLabels[figure.id])}
                </Button>
              </Html>
            )}
          </group>
        ))}
        {movingFigure && (
          <FigureMoveHandle
            figure={movingFigure}
            onMove={(position) => onTransformFigure(movingFigure.id, { position })}
            onDragging={setDragging}
            onHint={onHint}
          />
        )}
      </Suspense>

      <SceneGizmo
        selection={selection && boneEditing && pose.figures.find((f) => f.id === selection.figureId)?.ultimateRigPose ? null : selection}
        figureMode={figureMode}
        boneRefs={boneRefs}
        figureRefs={figureRefs}
        onRotateBone={onRotateBone}
        onTransformFigure={onTransformFigure}
      />

      <OrbitControls makeDefault enableDamping enabled={!dragging} target={pose.camera.target} />
      {registerCamera && <CameraBridge register={registerCamera} />}
      {onFrame && <FrameReporter onFrame={onFrame} figureRefs={figureRefs} />}
      {pointerBlocked && <PointerFilter blocked={pointerBlocked} />}
    </Canvas>
  );
}

/**
 * Ring on the floor under a figure's feet. Dragging it moves the figure
 * across the ground (x and z); its height is left alone. Hidden in captures.
 */
function FigureMoveHandle({ figure, onMove, onDragging, onHint }: {
  figure: Figure;
  onMove: (position: [number, number, number]) => void;
  onDragging: (dragging: boolean) => void;
  onHint: (hint: string | null) => void;
}) {
  const t = useT();
  const drag = useRef<{ pointerId: number; offset: THREE.Vector3 } | null>(null);
  const [hovered, setHovered] = useState(false);
  const [active, setActive] = useState(false);
  const plane = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
  const radius = 0.42 * figure.scale;
  const hit = (ray: THREE.Ray) => ray.intersectPlane(plane.current, new THREE.Vector3());

  return (
    <group position={[figure.position[0], 0.006, figure.position[2]]} userData={{ captureHide: true }}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={10}
        onPointerOver={(event) => { event.stopPropagation(); setHovered(true); document.body.style.cursor = "grab"; }}
        onPointerOut={() => { setHovered(false); if (!drag.current) document.body.style.cursor = ""; }}
        onPointerDown={(event) => {
          event.stopPropagation();
          const point = hit(event.ray);
          if (!point) return;
          drag.current = { pointerId: event.pointerId, offset: new THREE.Vector3(figure.position[0], 0, figure.position[2]).sub(point) };
          (event.target as Element).setPointerCapture(event.pointerId);
          document.body.style.cursor = "grabbing";
          setActive(true);
          onDragging(true);
          onHint(t("바닥 위에서 위치를 옮기는 중"));
        }}
        onPointerMove={(event) => {
          if (!drag.current || event.pointerId !== drag.current.pointerId) return;
          event.stopPropagation();
          const point = hit(event.ray);
          if (!point) return;
          const next = point.add(drag.current.offset);
          onMove([Math.round(next.x * 1000) / 1000, figure.position[1], Math.round(next.z * 1000) / 1000]);
        }}
        onPointerUp={(event) => {
          if (!drag.current || event.pointerId !== drag.current.pointerId) return;
          event.stopPropagation();
          (event.target as Element).releasePointerCapture(event.pointerId);
          drag.current = null;
          setActive(false);
          document.body.style.cursor = hovered ? "grab" : "";
          onDragging(false);
          onHint(null);
        }}>
        <circleGeometry args={[radius, 40]} />
        <meshBasicMaterial color={FIGURE_MOVING} transparent opacity={hovered || active ? 0.28 : 0.14} depthTest={false} depthWrite={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={11} raycast={() => null}>
        <ringGeometry args={[radius * 0.86, radius, 48]} />
        <meshBasicMaterial color={FIGURE_MOVING} transparent opacity={0.9} depthTest={false} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * Inside the figures' Suspense boundary: true once every model is in the scene, false again while
 * another one loads. A layout effect, because only those are undone when Suspense hides its children.
 */
function ReadySignal({ onReady }: { onReady: (ready: boolean) => void }) {
  useLayoutEffect(() => {
    onReady(true);
    return () => onReady(false);
  }, [onReady]);
  return null;
}

/** Hands the overlay the view after each render, when every matrix (grounding included) is current. */
function FrameReporter({ onFrame, figureRefs }: { onFrame: (frame: SceneFrame) => void; figureRefs: React.RefObject<Map<string, THREE.Object3D>> }) {
  const { camera, gl } = useThree();
  const latest = useRef(onFrame);
  useEffect(() => { latest.current = onFrame; }, [onFrame]);
  useEffect(() => {
    const frame: SceneFrame = { camera, canvas: gl.domElement, figureRoot: (id) => figureRefs.current?.get(id) ?? null };
    return addAfterEffect(() => latest.current(frame));
  }, [camera, gl, figureRefs]);
  return null;
}

/** While `blocked()` holds, pointer rays hit nothing in 3D (a DOM point is on top). */
function PointerFilter({ blocked }: { blocked: () => boolean }) {
  const setEvents = useThree((state) => state.setEvents);
  useEffect(() => {
    setEvents({ filter: (hits) => blocked() ? [] : hits });
    return () => setEvents({ filter: undefined });
  }, [blocked, setEvents]);
  return null;
}

type Orbit = { target: THREE.Vector3; update: () => void };

function readCamera(camera: THREE.Camera, controls: unknown): CameraState | null {
  const orbit = controls as Orbit | null;
  return orbit && camera instanceof THREE.PerspectiveCamera
    ? { position: camera.position.toArray(), target: orbit.target.toArray(), fov: camera.fov } : null;
}

function restoreCamera(camera: THREE.PerspectiveCamera, target: THREE.Vector3, state: CameraState) {
  camera.position.set(...state.position);
  target.set(...state.target);
  camera.fov = state.fov;
  camera.updateProjectionMatrix();
}

/**
 * Hands the page a reader and a restorer for the orbit camera. The <Canvas>
 * camera prop applies only at mount, so a camera loaded later (a feed or saved
 * composition) has to come through restore(). Registers only once the
 * OrbitControls exist (makeDefault sets them in an effect), so a restore the
 * page queued before then is not dropped.
 */
function CameraBridge({ register }: { register: (access: CameraAccess) => void }) {
  const { camera, controls } = useThree();
  useEffect(() => {
    const orbit = controls as unknown as Orbit | null;
    if (!orbit) return;
    register({
      read: () => readCamera(camera, controls),
      restore: (state) => {
        if (!(camera instanceof THREE.PerspectiveCamera)) return;
        restoreCamera(camera, orbit.target, state);
        orbit.update();
      },
      viewAspect: () => camera instanceof THREE.PerspectiveCamera ? camera.aspect : null,
    });
  }, [camera, controls, register]);
  return null;
}

// useGLTF가 서스펜드하므로 반드시 <Suspense> 안에서 호출돼야 한다. 템플릿은
// 한 번만 준비하고 피규어마다 복제해 쓴다.
function MannequinFigures({
  figures,
  selection,
  boneEditing,
  onSelect,
  registerBone,
  registerFigureRoot,
}: {
  figures: Figure[];
  selection: Selection | null;
  boneEditing: boolean;
  onSelect: (sel: Selection | null) => void;
  registerBone: (
    figureId: string,
    bone: string,
    obj: THREE.Object3D | null,
  ) => void;
  registerFigureRoot: (figureId: string, obj: THREE.Object3D | null, rig: "legacy" | "ultimate") => void;
}) {
  const template: MannequinTemplate = useMannequinTemplate();

  return (
    <>
      {figures.map((f) => (
        <FigureMannequin
          key={f.id}
          figure={f}
          template={template}
          isSelected={selection?.figureId === f.id}
          selectedBone={selection?.figureId === f.id ? selection.bone : null}
          boneEditing={boneEditing}
          onSelectFigure={(id) => onSelect({ figureId: id, bone: null })}
          onSelectBone={(id, bone) => onSelect({ figureId: id, bone })}
          registerBone={registerBone}
          registerFigureRoot={registerFigureRoot}
        />
      ))}
    </>
  );
}

function CaptureBinder({
  registerCapture,
  figureRefs,
  figureRigRefs,
  figures,
  aspect,
}: {
  registerCapture: (fn: CaptureScene) => void;
  figureRefs: React.RefObject<Map<string, THREE.Object3D>>;
  figureRigRefs: React.RefObject<Map<string, "legacy" | "ultimate">>;
  figures: Figure[];
  aspect: number;
}) {
  const t = useT();
  const { gl, scene, camera, controls } = useThree();
  useEffect(() => {
    registerCapture((requested) => {
      if (!captureSceneReady(requested, figures, scene, figureRefs.current, figureRigRefs.current)) return null;
      // Temporarily hide editor-only overlays (joint markers, gizmo) so they
      // never appear in the captured / generated image. Restore after.
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o) => {
        const g = o as {
          isTransformControlsRoot?: boolean;
          isTransformControlsGizmo?: boolean;
        };
        const isGizmo =
          g.isTransformControlsRoot === true ||
          g.isTransformControlsGizmo === true;
        if ((o.userData?.captureHide || isGizmo) && o.visible) {
          o.visible = false;
          hidden.push(o);
        }
      });
      let dataUrl: string;
      // Read with the render below, before any await, so it is the view the PNG shows.
      const view = readCamera(camera, controls);
      const width = gl.domElement.width;
      const height = gl.domElement.height;
      try {
        gl.render(scene, camera);
        const frame = captureFrame(width, height, aspect);
        const output = document.createElement("canvas");
        output.width = Math.max(1, Math.round(frame.width));
        output.height = Math.max(1, Math.round(frame.height));
        const context = output.getContext("2d");
        if (!context) throw new Error(t("캔버스 캡처를 준비할 수 없습니다"));
        context.drawImage(gl.domElement, frame.x, frame.y, frame.width, frame.height, 0, 0, output.width, output.height);
        dataUrl = output.toDataURL("image/png");
      } finally {
        for (const o of hidden) o.visible = true;
      }

      // 픽셀을 뽑은 것과 정확히 같은 카메라 상태에서 피규어 화면 위치를 잰다.
      // 주의: page의 applyDistortion이 이 뒤에 픽셀을 왜곡하므로 좌표가 미세하게
      // 어긋난다 — 좌/중/우 수준의 서술에는 영향이 없다.
      const layout: FigureLayout[] = [];
      const v = new THREE.Vector3();
      // A joint's position in the output frame, or null when it is behind the camera.
      const screenPoint = (node: THREE.Object3D | undefined): ScreenPoint | null => {
        if (!node) return null;
        const p = node.getWorldPosition(new THREE.Vector3()).project(camera);
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || p.z > 1) return null;
        const c = frameCoordinates((p.x + 1) / 2, (1 - p.y) / 2, width, height, aspect);
        return [c.x, c.y];
      };
      figureRefs.current?.forEach((obj, figureId) => {
        obj.getWorldPosition(v);
        v.y += BODY_CENTER_Y * obj.scale.y;
        // project()가 v를 덮어쓰므로 거리를 먼저 잰다.
        const depth = camera.position.distanceTo(v);
        v.project(camera); // → NDC(-1..1)
        const coordinates = frameCoordinates((v.x + 1) / 2, (1 - v.y) / 2, width, height, aspect);
        layout.push({
          figureId,
          x: coordinates.x,
          y: coordinates.y,
          depth,
          // Legacy (skinned-v3) bones have other names: those figures omit landmarks.
          ...(figureRigRefs.current?.get(figureId) === "ultimate" ? { landmarks: ultimateLandmarks(obj, screenPoint) } : {}),
        });
      });

      return { dataUrl, layout, camera: view };
    });
  }, [gl, scene, camera, controls, registerCapture, figureRefs, figureRigRefs, figures, aspect, t]);
  return null;
}

/**
 * Screen points of an ultimate-rig figure's joints. head is the Head joint (where
 * the head meets the neck), chest the Chest joint, hips the Hips (root) joint,
 * knees the midpoint of both knee joints and feet the ankle lower on screen.
 */
function ultimateLandmarks(
  root: THREE.Object3D,
  point: (node: THREE.Object3D | undefined) => ScreenPoint | null,
): FigureLayout["landmarks"] {
  const at = (id: UltimateJointId) => point(root.getObjectByName(ULTIMATE_JOINTS[id].node));
  const found: [keyof NonNullable<FigureLayout["landmarks"]>, ScreenPoint | null][] = [
    ["head", at("head")],
    ["chest", at("chest")],
    ["hips", at("root")],
    ["knees", midpoint(at("knee_l"), at("knee_r"))],
    ["feet", lowerPoint(at("ankle_l"), at("ankle_r"))],
  ];
  return Object.fromEntries(found.filter(([, value]) => value)) as FigureLayout["landmarks"];
}

// 기즈모는 항상 한 개만 마운트한다 — TransformControls 여러 개가 동시에 붙으면
// makeDefault OrbitControls의 활성/비활성 토글이 서로를 덮어써 카메라가 끊긴다.
function SceneGizmo({
  selection,
  figureMode,
  boneRefs,
  figureRefs,
  onRotateBone,
  onTransformFigure,
}: {
  selection: Selection | null;
  figureMode: FigureMode;
  boneRefs: React.RefObject<Map<string, THREE.Object3D>>;
  figureRefs: React.RefObject<Map<string, THREE.Object3D>>;
  onRotateBone: (
    figureId: string,
    bone: string,
    rot: [number, number, number],
  ) => void;
  onTransformFigure: (figureId: string, patch: FigureTransformPatch) => void;
}) {
  const [target, setTarget] = useState<THREE.Object3D | null>(null);
  const figureId = selection?.figureId ?? null;
  const bone = selection?.bone ?? null;

  useEffect(() => {
    if (!figureId) {
      setTarget(null);
      return;
    }
    // 새로 마운트된 피규어의 ref는 아직 안 채워졌을 수 있으므로 한 프레임 뒤 조회.
    const handle = requestAnimationFrame(() => {
      const found = bone
        ? (boneRefs.current?.get(`${figureId}:${bone}`) ?? null)
        : (figureRefs.current?.get(figureId) ?? null);
      setTarget(found);
    });
    return () => cancelAnimationFrame(handle);
  }, [figureId, bone, boneRefs, figureRefs]);

  if (!figureId || !target) return null;

  if (bone) {
    return (
      <TransformControls
        object={target}
        mode="rotate"
        space="local"
        size={0.7}
        onObjectChange={() => {
          // Free 3D rotation: read the bone's current delta from its rest pose
          // and store it as-is. We do NOT clamp or re-apply the quaternion here —
          // doing so forced a quaternion→Euler→quaternion round trip that snapped
          // the rotation at gimbal-lock and bent it onto the wrong axis. Per-axis
          // limits (limits.ts) are applied only when a preset or saved pose is applied.
          const rest = target.userData.restQuat as THREE.Quaternion | undefined;
          if (!rest) {
            onRotateBone(figureId, bone, [
              target.rotation.x,
              target.rotation.y,
              target.rotation.z,
            ]);
            return;
          }
          const deltaQ = rest.clone().invert().multiply(target.quaternion);
          const e = new THREE.Euler().setFromQuaternion(deltaQ, "XYZ");
          onRotateBone(figureId, bone, [e.x, e.y, e.z]);
        }}
      />
    );
  }

  // 피규어 배치. 이동은 바닥면(XZ)만, 회전은 좌우(yaw)만 노출한다 — 마네킹이
  // 공중에 뜨거나 옆으로 누워 버리는 조작을 애초에 막는다.
  const isTranslate = figureMode === "translate";
  return (
    <TransformControls
      object={target}
      mode={isTranslate ? "translate" : "rotate"}
      space={isTranslate ? "world" : "local"}
      size={0.9}
      showX={isTranslate}
      showY={!isTranslate}
      showZ={isTranslate}
      onObjectChange={() => {
        if (isTranslate) {
          // y는 건드리지 않는다 — 기즈모에 Y 핸들이 없기도 하지만, 앉기·무릎
          // 꿇기 프리셋이 넣어 둔 접지 높이를 이동 중에 0으로 되돌리면 안 된다.
          onTransformFigure(figureId, {
            position: [
              target.position.x,
              target.position.y,
              target.position.z,
            ],
          });
        } else {
          onTransformFigure(figureId, { rotationY: target.rotation.y });
        }
      }}
    />
  );
}
