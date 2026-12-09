"use client";

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode, type Ref } from "react";
import * as THREE from "three";
import type { FigureTransformPatch, SceneFrame } from "@/components/pose-editor/scene";
import { ULTIMATE_JOINTS, type UltimateJointId } from "@/lib/pose/ultimate-rig";
import { CONTROL_JOINTS, controlJoint, dotTier, groupJoints, jointDisplayName, type DotTier, type JointSide } from "@/lib/pose/ultimate-rig-controls-map";
import { BASE_DOTS, DOT_HIT_PAD, DOT_SIZE, DRAG_THRESHOLD, SKELETON_SEGMENTS, THIN_WIDTH } from "@/lib/pose/ultimate-rig-skeleton";
import type { UltimateEffector } from "@/lib/pose/ultimate-rig-ik";
import { isLimbEffector, limbChain, solveLimbIkAnalytic } from "@/lib/pose/ultimate-rig-limb-ik";
import { capturePin, chainKey, pinFromWorld, pinOffset, pinWorld, samePin, solvePins, type FigurePins, type LimbPin, type PinMap } from "@/lib/pose/ultimate-rig-pins";
import { groundedRootY, lowestVertexY, rootForHips } from "@/lib/pose/ultimate-rig-grounding";
import { axisParameter, segmentDistance } from "@/lib/pose/axis-drag";
import type { PoseState, Selection } from "@/types/pose";
import { canMove } from "./gizmo-bar";

const SIDE_COLOR: Record<JointSide, string> = { c: "var(--joint-center)", l: "var(--joint-left)", r: "var(--joint-right)" };
const AXIS_COLOR = ["var(--axis-x)", "var(--axis-y)", "var(--axis-z)"] as const;
const AXIS_NAME = ["X", "Y", "Z"] as const;
const WORLD_AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)] as const;
/** Arrow length on screen at the figure's scale (pixels), and the gap left around the joint's point. */
const ARROW_PX = 72;
const ARROW_GAP = 14;
const ARROW_HIT = [7, 12] as const;
// Stacking and hit order when points overlap: the selected point, then knuckles (shown on demand), then by size.
const PRIORITY: Record<DotTier, number> = { aux: 1, main: 2, end: 3, finger: 4 };
const NARROW = "(max-width: 860px), (pointer: coarse)";

function useNarrow() {
  return useSyncExternalStore(
    (notify) => { const list = window.matchMedia(NARROW); list.addEventListener("change", notify); return () => list.removeEventListener("change", notify); },
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
}

type Vec3 = [number, number, number];
type Dot = { id: UltimateJointId; tier: DotTier; side: JointSide; radius: number; draggable: boolean; priority: number };
type WorldPin = { position: THREE.Vector3; quaternion: THREE.Quaternion };
/** A drag in progress: a hand or foot (limb IK) or the hips (the whole body), in the camera plane or along one world axis. */
type Drag = {
  kind: "limb" | "hips";
  plane: THREE.Plane;
  offset: THREE.Vector3;
  axis: { direction: THREE.Vector3; origin: THREE.Vector3; start: number } | null;
  /** The hand's or foot's world rotation at the start: it keeps it (개발 전달 v1.1 §5). */
  endQuaternion: THREE.Quaternion | null;
  /** Hips: pins stay put in the world while the root moves under them. */
  pinsWorld: Partial<Record<UltimateEffector, WorldPin>>;
  /** Hips: where the hips last stood with every pin held (world). */
  hips: THREE.Vector3;
  /** Hips: the lowest the root may go (the floor, or the figure's own height if it was placed lower). */
  floor: number;
  touched: Set<UltimateJointId>;
  rootMoved: boolean;
  missed: UltimateEffector | null;
  pending: { x: number; y: number } | null;
  frame: number;
};
type Press = { id: UltimateJointId | null; axis: 0 | 1 | 2 | null; pointerId: number; x: number; y: number; touch: boolean; draggable: boolean; moved: boolean; drag: Drag | null };

/** The selected movable joint's world position (meters), for the joint card's position fields. */
export type JointReadout = { figureId: string; joint: UltimateJointId; position: Vec3 } | null;
type OverlayHandlers = {
  frame: (frame: SceneFrame) => void;
  blocked: () => boolean;
  moveJoint: (joint: UltimateJointId, world: Vec3) => { reached: boolean } | null;
  capturePin: (effector: UltimateEffector) => LimbPin | null;
};
/**
 * Connects the 3D scene to the overlay, and the side panel to both: give `onFrame` and
 * `pointerBlocked` to `PoseScene`, the link to `JointOverlay` (it plugs its handlers in), and the
 * link's `readout` / `moveJoint` / `capturePin` to the joint card. Make one per canvas.
 */
export type OverlayLink = {
  onFrame: (frame: SceneFrame) => void;
  pointerBlocked: () => boolean;
  connect: (handlers: OverlayHandlers) => () => void;
  readout: () => JointReadout;
  publish: (readout: JointReadout) => void;
  subscribe: (listener: () => void) => () => void;
  /** Moves a hand, foot or the hips to a world point (meters), as one undo step. Null when nothing is shown. */
  moveJoint: (joint: UltimateJointId, world: Vec3) => { reached: boolean } | null;
  /** A pin for where the shown figure's hand or foot is now. */
  capturePin: (effector: UltimateEffector) => LimbPin | null;
};
export function createOverlayLink(): OverlayLink {
  let handlers: OverlayHandlers | null = null;
  let current: JointReadout = null;
  const listeners = new Set<() => void>();
  return {
    onFrame: (frame) => handlers?.frame(frame),
    pointerBlocked: () => handlers?.blocked() ?? false,
    connect: (next) => {
      handlers = next;
      return () => { if (handlers === next) handlers = null; };
    },
    readout: () => current,
    publish: (readout) => { current = readout; listeners.forEach((listener) => listener()); },
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    moveJoint: (joint, world) => handlers?.moveJoint(joint, world) ?? null,
    capturePin: (effector) => handlers?.capturePin(effector) ?? null,
  };
}

type Props = {
  pose: PoseState;
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
  onRotateBone: (figureId: string, bone: string, rotation: [number, number, number]) => void;
  onTransformFigure: (figureId: string, patch: FigureTransformPatch) => void;
  /** Off while the result shows or no new-rig figure is being edited: nothing is drawn or caught. */
  active: boolean;
  showPoints: boolean;
  showFingerPoints: boolean;
  /** Points can be dragged (every mode but select). */
  canDrag: boolean;
  /** IK: wrists and ankles drag through the limb, pins act. FK: only the hips move. */
  ik: boolean;
  limitJoints: boolean;
  /** W (move) mode: movable points stand out, the selected one gets world-axis arrows. */
  moveMode: boolean;
  pins: PinMap;
  onPinsChange: (figureId: string, pins: FigurePins) => void;
  /** A drag cannot reach: the arm or leg that falls short ("팔", "다리"), null once it reaches or ends. */
  onReachMiss: (limb: string | null) => void;
  /** A point is hovered, pressed or dragged: the canvas hides its bottom hint line meanwhile. */
  onPointActive: (active: boolean) => void;
  link: OverlayLink;
  /** The 3D scene, wired to `link`. */
  children: ReactNode;
};

const limbWord = (effector: UltimateEffector) => effector.startsWith("wrist") ? "팔" : "다리";
const bone = (root: THREE.Object3D, id: UltimateJointId) => root.getObjectByName(ULTIMATE_JOINTS[id].node) ?? null;
/** The figure's model and its grounding hook (set by `UltimateRigFigure` on its body group). */
function bodyOf(root: THREE.Object3D): { model: THREE.Object3D; reground: () => void } | null {
  let found: { model: THREE.Object3D; reground: () => void } | null = null;
  root.traverse((object) => { if (!found && object.userData.reground && object.userData.model) found = { model: object.userData.model, reground: object.userData.reground }; });
  return found;
}

/**
 * Joint points and bone lines over the workroom's 3D scene, for the selected figure only.
 * DOM, never WebGL, so captures and generated images never contain them. Positions are
 * written straight to the SVG after every rendered frame (no React state per frame).
 *
 * Points catch the pointer themselves (hit test in pixels, before the 3D scene sees it): a press
 * selects. Dragging a wrist or ankle point (IK) moves the hand or foot through the limb's analytic
 * IK, keeping its world rotation; dragging the hips point moves the whole body, re-solving pinned
 * limbs and reading the height back from the ground (the root's own `position`). In W, the
 * selected movable joint shows world-axis arrows that move it along one axis. Dragging any other
 * point turns the view, and wheel / pinch always reach the camera. A drag changes the live 3D
 * objects once per frame and hands the result to the page once, when it ends (one undo step).
 *
 * Pins (IK only): after a render, a pinned limb that something else moved is solved back onto its
 * pin; a limb whose own joints changed (its card, rings, tools) moves its pin instead.
 */
export function JointOverlay({ pose, selection, onSelect, onRotateBone, onTransformFigure, active, showPoints, showFingerPoints, canDrag, ik, limitJoints, moveMode, pins, onPinsChange, onReachMiss, onPointActive, link, children }: Props) {
  const narrow = useNarrow();
  const ultimate = pose.figures.filter((figure) => figure.ultimateRigPose);
  // The selected figure; with nothing selected, the only new-rig figure (a 2-person scene waits for a pick).
  const figureId = selection && ultimate.some((figure) => figure.id === selection.figureId) ? selection.figureId
    : !selection && ultimate.length === 1 ? ultimate[0].id : null;
  const selected = selection?.figureId === figureId ? controlJoint(selection?.bone)?.id ?? null : null;
  const shown = active && !!figureId;
  const figurePins = figureId ? pins[figureId] : undefined;
  const pinned = useMemo(() => new Set(Object.keys(figurePins ?? {})), [figurePins]);
  const figureY = pose.figures.find((figure) => figure.id === figureId)?.position[1] ?? 0;
  const figureJoints = pose.figures.find((figure) => figure.id === figureId)?.ultimateRigPose?.joints;

  const dots = useMemo<Dot[]>(() => {
    if (!shown) return [];
    const selectedGroup = selected ? controlJoint(selected)!.group : null;
    const body = new Set<UltimateJointId>(showPoints
      ? CONTROL_JOINTS.filter((joint) => joint.kind !== "finger").map((joint) => joint.id)
      : [...BASE_DOTS, ...(selectedGroup ? groupJoints(selectedGroup).filter((id) => controlJoint(id)!.kind !== "finger") : [])]);
    // Knuckles: both hands with "손가락 점", else the hand whose wrist or finger is selected.
    const hands = showFingerPoints ? ["l", "r"] : selected && (selected.startsWith("wrist_") || controlJoint(selected)!.kind === "finger") ? [controlJoint(selected)!.side] : [];
    const fingers = CONTROL_JOINTS.filter((joint) => joint.kind === "finger" && hands.includes(joint.side)).map((joint) => joint.id);
    const ids = [...body, ...fingers];
    if (selected && !ids.includes(selected)) ids.push(selected);
    return ids.map((id): Dot => {
      const joint = controlJoint(id)!;
      // Wrists and ankles drag in IK, the hips in IK and FK; nothing drags in select mode (개발 전달 v1.1 §4·§5).
      const draggable = canDrag && canMove(id, ik);
      const tier = joint.kind === "end" && !ik ? "main" : dotTier(id);
      const radius = DOT_SIZE[tier][narrow ? 1 : 0] / 2;
      return { id, tier, side: joint.side, radius, draggable, priority: id === selected ? 9 : PRIORITY[tier] };
    }).sort((a, b) => a.priority - b.priority);
  }, [shown, selected, showPoints, showFingerPoints, canDrag, ik, narrow]);
  // W: the selected joint's world-axis arrows, when it can move.
  const arrows = shown && moveMode && !!selected && canMove(selected, ik);

  // Everything the per-frame writer and the pointer handlers read, kept current without re-creating them.
  const latest = { figureId, dots, selected, limitJoints, ik, arrows, figurePins, figureY, figureJoints, onSelect, onRotateBone, onTransformFigure, onPinsChange, onReachMiss, onPointActive, shown, link };
  const state = useRef(latest);
  useEffect(() => { state.current = latest; });

  const wrap = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const dotRefs = useRef(new Map<UltimateJointId, SVGGElement>());
  const segmentRefs = useRef(new Map<number, SVGElement>());
  const arrowX = useRef<SVGGElement>(null);
  const arrowY = useRef<SVGGElement>(null);
  const arrowZ = useRef<SVGGElement>(null);
  const targetLine = useRef<SVGLineElement>(null);
  const targetRing = useRef<SVGCircleElement>(null);
  const frameRef = useRef<SceneFrame | null>(null);
  // Canvas-local pixel position of every drawn point, from the last frame.
  const screen = useRef(new Map<UltimateJointId, { x: number; y: number }>());
  // The arrows on screen, from the last frame: start and tip in canvas pixels.
  const arrowScreen = useRef<{ axis: 0 | 1 | 2; from: [number, number]; to: [number, number] }[]>([]);
  // Points shrink (never their hit area) while the figure is small on screen, so they do not bury it.
  const dotScale = useRef(1);
  const nodes = useRef<{ root: THREE.Object3D | null; byName: Map<string, THREE.Object3D | null> }>({ root: null, byName: new Map() });
  const press = useRef<Press | null>(null);
  const hovered = useRef<UltimateJointId | null>(null);
  const hoveredAxis = useRef<0 | 1 | 2 | null>(null);
  // The hovered point's name, next to the point (not in the canvas's bottom line, where it hid the Q/W/E bar).
  const tip = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);
  // A drag's aim when it falls short: the target (world) and the hand or foot that misses it.
  const target = useRef<{ end: THREE.Vector3; effector: UltimateEffector } | null>(null);
  // Pins: the limb angles last seen on its pin (to tell "moved by something else" from "edited itself").
  const pinChains = useRef(new Map<string, string>());
  const pinsStale = useRef(false);
  const lastReadout = useRef<JointReadout>(null);
  // Ends a drag in progress from outside the pointer handlers (the overlay going inactive).
  const finishRef = useRef<() => void>(() => {});

  /** Applies one drag position to the live 3D figure: IK for a hand or foot, placement for the hips. */
  const apply = useCallback((drag: Drag, root: THREE.Object3D, id: UltimateJointId, point: THREE.Vector3) => {
    const { limitJoints: enforceLimits, ik: ikOn, figurePins: currentPins } = state.current;
    const body = bodyOf(root);
    if (drag.kind === "limb" && isLimbEffector(id)) {
      const result = solveLimbIkAnalytic(root, id, point, { enforceLimits, endWorldQuaternion: drag.endQuaternion });
      limbChain(id).forEach((joint) => drag.touched.add(joint));
      drag.missed = result.reached ? null : id;
      target.current = result.reached ? null : { end: point.clone(), effector: id };
    } else {
      const hips = bone(root, "root");
      if (!hips) return;
      const pinned = ikOn && currentPins && Object.keys(currentPins).length ? currentPins : null;
      /** Puts the hips at `goal` (the whole body follows) and solves the pinned limbs under them. */
      const place = (goal: THREE.Vector3) => {
        root.updateWorldMatrix(true, true);
        root.position.set(...rootForHips(root.position.toArray() as Vec3, hips.getWorldPosition(new THREE.Vector3()).toArray() as Vec3, goal.toArray() as Vec3));
        root.updateMatrixWorld(true);
        return pinned ? solvePins(root, pinned, { enforceLimits, world: drag.pinsWorld }) : null;
      };
      let goal = point.clone();
      let solved = place(goal);
      const turned = solved?.turned[0] ?? null;
      if (turned && !place(drag.hips)?.turned.length) {
        // A wrist or ankle limit keeps a pinned hand or foot from holding its rotation (lowering the
        // hips past the ankle's bend tips the feet onto their toes, and the grounding would lift the
        // body off the pins after the drag). The hips go only as far as every pin still holds: the
        // furthest point between where they last held and the pointer.
        let held = 0;
        let over = 1;
        for (let i = 0; i < 12; i++) {
          const t = (held + over) / 2;
          if (place(drag.hips.clone().lerp(point, t))?.turned.length) over = t; else held = t;
        }
        goal = drag.hips.clone().lerp(point, held);
        solved = place(goal);
      }
      drag.hips.copy(goal);
      drag.rootMoved = true;
      drag.missed = solved ? (solved.missed[0] ?? turned) : null;
      if (solved) (Object.keys(solved.rotations) as UltimateJointId[]).forEach((joint) => drag.touched.add(joint));
      // 접지 역산: the root's height is where the solved pose's lowest point is now, never under the floor.
      if (body) {
        root.updateMatrixWorld(true);
        const lowest = lowestVertexY(body.model);
        if (Number.isFinite(lowest)) root.position.y = groundedRootY(lowest, drag.floor);
        root.updateMatrixWorld(true);
      }
      const aim = drag.missed && drag.pinsWorld[drag.missed];
      target.current = drag.missed && aim ? { end: aim.position.clone(), effector: drag.missed } : null;
    }
    body?.reground();
    state.current.onReachMiss(drag.missed ? limbWord(drag.missed) : null);
  }, []);

  /** Hands a finished drag to the page: the changed joints, the hips' placement, moved pins. One state update, one undo step. */
  const commit = useCallback((drag: Drag, root: THREE.Object3D, id: UltimateJointId) => {
    const { figureId: figure, figurePins: currentPins, onRotateBone: rotate, onTransformFigure: transform, onPinsChange: pinsChange, ik: ikOn } = state.current;
    if (!figure) return;
    for (const joint of drag.touched) {
      const node = bone(root, joint);
      if (node) rotate(figure, joint, [node.rotation.x, node.rotation.y, node.rotation.z]);
    }
    if (drag.rootMoved) transform(figure, { position: root.position.toArray().map((value) => Math.round(value * 1e4) / 1e4) as Vec3 });
    if (ikOn && currentPins) {
      let next: FigurePins | null = null;
      if (drag.rootMoved) {
        next = {};
        for (const [effector, world] of Object.entries(drag.pinsWorld) as [UltimateEffector, WorldPin][]) next[effector] = pinFromWorld(root, world);
      } else if (isLimbEffector(id) && currentPins[id]) {
        const moved = capturePin(root, id);
        if (moved) next = { ...currentPins, [id]: moved };
      }
      if (next) pinsChange(figure, next);
    }
    for (const effector of Object.keys(currentPins ?? {}) as UltimateEffector[]) pinChains.current.set(`${figure}:${effector}`, chainKey(root, effector));
    target.current = null;
    state.current.onReachMiss(null);
  }, []);

  /** A drag (or a typed position) for joint `id` starting now. */
  const startDrag = useCallback((root: THREE.Object3D, id: UltimateJointId, camera: THREE.Camera): Drag | null => {
    const node = bone(root, id);
    if (!node) return null;
    root.updateWorldMatrix(true, true);
    const origin = node.getWorldPosition(new THREE.Vector3());
    const { figurePins: currentPins, ik: ikOn, figureY: y } = state.current;
    const pinsWorld: Drag["pinsWorld"] = {};
    if (id === "root" && ikOn && currentPins) for (const [effector, pin] of Object.entries(currentPins) as [UltimateEffector, LimbPin][]) pinsWorld[effector] = pinWorld(root, pin);
    return {
      kind: id === "root" ? "hips" : "limb",
      plane: new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), origin),
      offset: new THREE.Vector3(),
      axis: null,
      endQuaternion: id === "root" ? null : node.getWorldQuaternion(new THREE.Quaternion()),
      pinsWorld, hips: origin.clone(), floor: Math.min(0, y), touched: new Set(), rootMoved: false, missed: null, pending: null, frame: 0,
    };
  }, []);

  /**
   * After a render: a pinned limb that something else moved (hips, chest, the figure turned by its
   * rings or sliders) goes back on its pin; a limb whose own angles changed moves its pin there.
   * Never during a drag (it handles pins itself) and only in IK. Leaving FK re-pins where the limbs are.
   */
  const enforcePins = useCallback((root: THREE.Object3D) => {
    const { figureId: figure, figurePins: currentPins, ik: ikOn, limitJoints: enforceLimits } = state.current;
    if (!figure || !currentPins) return;
    const effectors = Object.keys(currentPins) as UltimateEffector[];
    if (!effectors.length) return;
    if (!ikOn) { pinsStale.current = true; return; }
    if (press.current?.drag) return;
    // The bones take a new pose in an effect, a frame after the figure's placement: wait until the
    // scene shows the pose the page holds (an undo would otherwise be re-solved from stale bones).
    if (!sceneShows(root, state.current.figureJoints)) return;
    let moved: FigurePins | null = null;
    const rotations: [UltimateJointId, [number, number, number]][] = [];
    for (const effector of effectors) {
      const pin = currentPins[effector]!;
      const key = `${figure}:${effector}`;
      const chain = chainKey(root, effector);
      const seen = pinChains.current.get(key);
      if (pinsStale.current || (seen !== undefined && seen !== chain)) {
        // The limb itself changed (or FK let it move freely): the pin follows the hand or foot.
        const here = capturePin(root, effector);
        if (here && !samePin(here, pin)) (moved ??= { ...currentPins })[effector] = here;
        pinChains.current.set(key, chain);
        continue;
      }
      pinChains.current.set(key, chain);
      const offset = pinOffset(root, effector, pin);
      if (offset.distance <= 0.002 && offset.angle <= 0.01) continue;
      const before = limbChain(effector).map((id) => bone(root, id)?.rotation.toArray().slice(0, 3) as number[] | undefined);
      solvePins(root, { [effector]: pin }, { enforceLimits });
      root.updateMatrixWorld(true);
      limbChain(effector).forEach((id, index) => {
        const node = bone(root, id);
        const was = before[index];
        if (node && was && [node.rotation.x, node.rotation.y, node.rotation.z].some((value, axis) => Math.abs(value - was[axis]) > 1e-5)) rotations.push([id, [node.rotation.x, node.rotation.y, node.rotation.z]]);
      });
      pinChains.current.set(key, chainKey(root, effector));
    }
    pinsStale.current = false;
    if (rotations.length) {
      bodyOf(root)?.reground();
      for (const [id, rotation] of rotations) state.current.onRotateBone(figure, id, rotation);
    }
    if (moved) state.current.onPinsChange(figure, moved);
  }, []);

  const onFrame = useCallback((frame: SceneFrame) => {
    frameRef.current = frame;
    const element = svg.current;
    const { figureId: id, dots: shownDots, shown: visible, selected: chosen } = state.current;
    const root = id ? frame.figureRoot(id) : null;
    if (!element) return;
    if (!root || !visible) {
      element.style.display = "none"; screen.current.clear(); arrowScreen.current = [];
      if (lastReadout.current) { lastReadout.current = null; state.current.link.publish(null); }
      return;
    }
    element.style.display = "";
    if (nodes.current.root !== root) nodes.current = { root, byName: new Map() };
    const node = (name: string) => {
      const cache = nodes.current.byName;
      if (!cache.has(name)) cache.set(name, root.getObjectByName(name) ?? null);
      return cache.get(name)!;
    };
    enforcePins(root);
    const { camera, canvas } = frame;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const world = new THREE.Vector3();
    const projectPoint = (point: THREE.Vector3): [number, number] | null => {
      world.copy(point).project(camera);
      if (!Number.isFinite(world.x) || world.z > 1 || world.z < -1) return null;
      return [(world.x + 1) / 2 * width, (1 - world.y) / 2 * height];
    };
    const project = (object: THREE.Object3D | null) => object ? projectPoint(new THREE.Vector3().setFromMatrixPosition(object.matrixWorld)) : null;
    // Pixels per meter of this figure at its chest, so line widths follow the zoom and the figure's size.
    const chest = node(ULTIMATE_JOINTS.chest.node);
    let perMeter = 300;
    if (chest && camera instanceof THREE.PerspectiveCamera) {
      const distance = camera.position.distanceTo(world.setFromMatrixPosition(chest.matrixWorld));
      perMeter = height * camera.zoom / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * Math.max(distance, 0.01)) * root.scale.y;
    }
    SKELETON_SEGMENTS.forEach((segment, index) => {
      const element = segmentRefs.current.get(index);
      if (!element) return;
      const a = project(node(segment.from));
      const b = project(node(segment.to));
      if (!a || !b) { element.setAttribute("visibility", "hidden"); return; }
      element.setAttribute("visibility", "visible");
      if (!segment.taper) {
        const finger = /(Thumb|Index|Middle|Ring|Pinky)/.test(segment.to);
        element.setAttribute("x1", a[0].toFixed(1)); element.setAttribute("y1", a[1].toFixed(1));
        element.setAttribute("x2", b[0].toFixed(1)); element.setAttribute("y2", b[1].toFixed(1));
        element.setAttribute("stroke-width", Math.min(finger ? 2 : 3, Math.max(finger ? 0.75 : 1.25, THIN_WIDTH * (finger ? 0.5 : 1) * perMeter)).toFixed(2));
        return;
      }
      element.setAttribute("d", taperPath(a, b, Math.min(15, Math.max(3, segment.taper[0] * perMeter / 2)), Math.min(7, Math.max(1.25, segment.taper[1] * perMeter / 2))));
    });
    screen.current.clear();
    // Full size once the figure stands 340px tall on screen, down to 55% below that.
    const scale = Math.min(1, Math.max(0.55, perMeter * 1.75 / 340));
    dotScale.current = scale;
    for (const dot of shownDots) {
      const element = dotRefs.current.get(dot.id);
      if (!element) continue;
      const at = project(node(ULTIMATE_JOINTS[dot.id].node));
      if (!at) { element.setAttribute("visibility", "hidden"); continue; }
      element.setAttribute("visibility", "visible");
      element.setAttribute("transform", `translate(${at[0].toFixed(1)} ${at[1].toFixed(1)}) scale(${scale.toFixed(2)})`);
      screen.current.set(dot.id, { x: at[0], y: at[1] });
    }
    // W: three world-axis arrows from the selected point, a fixed length on screen at the figure's scale.
    arrowScreen.current = [];
    const drag = press.current?.drag ?? null;
    const selectedNode = chosen ? node(ULTIMATE_JOINTS[chosen].node) : null;
    for (const axis of [0, 1, 2] as const) {
      const element = [arrowX, arrowY, arrowZ][axis].current;
      if (!element) continue;
      const from = selectedNode && state.current.arrows ? project(selectedNode) : null;
      // While dragging, only the arrow in use stays (none for a free drag).
      const showing = from && (!drag || drag.axis?.direction.equals(WORLD_AXES[axis]));
      const tipAt = showing ? projectPoint(new THREE.Vector3().setFromMatrixPosition(selectedNode!.matrixWorld).addScaledVector(WORLD_AXES[axis], ARROW_PX / perMeter * root.scale.y)) : null;
      const length = from && tipAt ? Math.hypot(tipAt[0] - from[0], tipAt[1] - from[1]) : 0;
      // An arrow seen almost end-on is too short to aim at: hide it.
      if (!from || !tipAt || length < ARROW_GAP + 12) { element.setAttribute("visibility", "hidden"); continue; }
      const ux = (tipAt[0] - from[0]) / length, uy = (tipAt[1] - from[1]) / length;
      const start: [number, number] = [from[0] + ux * ARROW_GAP, from[1] + uy * ARROW_GAP];
      element.setAttribute("visibility", "visible");
      const [line, head, label] = Array.from(element.children) as [SVGLineElement, SVGPolygonElement, SVGTextElement];
      line.setAttribute("x1", start[0].toFixed(1)); line.setAttribute("y1", start[1].toFixed(1));
      line.setAttribute("x2", (tipAt[0] - ux * 8).toFixed(1)); line.setAttribute("y2", (tipAt[1] - uy * 8).toFixed(1));
      const px = -uy, py = ux;
      head.setAttribute("points", `${tipAt[0].toFixed(1)},${tipAt[1].toFixed(1)} ${(tipAt[0] - ux * 11 + px * 5.5).toFixed(1)},${(tipAt[1] - uy * 11 + py * 5.5).toFixed(1)} ${(tipAt[0] - ux * 11 - px * 5.5).toFixed(1)},${(tipAt[1] - uy * 11 - py * 5.5).toFixed(1)}`);
      label.setAttribute("x", (tipAt[0] + ux * 9).toFixed(1)); label.setAttribute("y", (tipAt[1] + uy * 9 + 4).toFixed(1));
      arrowScreen.current.push({ axis, from: start, to: tipAt });
    }
    placeTip(tip.current, hovered.current && !press.current?.drag ? screen.current.get(hovered.current) : undefined);
    // A drag that cannot reach: a dashed line from the real hand or foot to the target, a dashed ring at the target.
    const line = targetLine.current;
    const ring = targetRing.current;
    const aim = target.current;
    const a = aim && project(node(ULTIMATE_JOINTS[aim.effector].node));
    const b = aim && projectPoint(aim.end);
    if (line && ring) {
      if (aim && a && b) {
        line.setAttribute("visibility", "visible"); ring.setAttribute("visibility", "visible");
        line.setAttribute("x1", a[0].toFixed(1)); line.setAttribute("y1", a[1].toFixed(1));
        line.setAttribute("x2", b[0].toFixed(1)); line.setAttribute("y2", b[1].toFixed(1));
        ring.setAttribute("cx", b[0].toFixed(1)); ring.setAttribute("cy", b[1].toFixed(1));
      } else { line.setAttribute("visibility", "hidden"); ring.setAttribute("visibility", "hidden"); }
    }
    // The card's position fields follow the selected movable joint (only when it moved 0.5 mm or more).
    const readout = chosen && id && canMove(chosen, state.current.ik) && selectedNode
      ? { figureId: id, joint: chosen, position: selectedNode.getWorldPosition(new THREE.Vector3()).toArray() as Vec3 } : null;
    const previous = lastReadout.current;
    if (!readout ? previous : !previous || previous.joint !== readout.joint || previous.figureId !== readout.figureId || readout.position.some((value, axis) => Math.abs(value - previous.position[axis]) > 5e-4)) {
      lastReadout.current = readout;
      state.current.link.publish(readout);
    }
  }, [enforcePins]);

  const pointerBlocked = useCallback(() => !!press.current || !!hovered.current || hoveredAxis.current !== null, []);

  /** The card's position fields: move a hand, foot or the hips to a world point, one undo step. */
  const moveJoint = useCallback((id: UltimateJointId, point: Vec3) => {
    const frame = frameRef.current;
    const figure = state.current.figureId;
    const root = frame && figure ? frame.figureRoot(figure) : null;
    if (!frame || !root || !canMove(id, state.current.ik) || !point.every(Number.isFinite)) return null;
    const drag = startDrag(root, id, frame.camera);
    if (!drag) return null;
    const goal = new THREE.Vector3(...point);
    if (drag.kind === "limb" && isLimbEffector(id)) {
      // Typed once, so the closed form may take a few polishing steps around the limits.
      const result = solveLimbIkAnalytic(root, id, goal, { enforceLimits: state.current.limitJoints, endWorldQuaternion: drag.endQuaternion, refine: true });
      limbChain(id).forEach((joint) => drag.touched.add(joint));
      bodyOf(root)?.reground();
      commit(drag, root, id);
      return { reached: result.reached };
    }
    apply(drag, root, id, goal);
    const reached = !drag.missed && (bone(root, "root")?.getWorldPosition(new THREE.Vector3()).distanceTo(goal) ?? Infinity) <= 0.01;
    commit(drag, root, id);
    return { reached };
  }, [apply, commit, startDrag]);

  const pinHere = useCallback((effector: UltimateEffector) => {
    const frame = frameRef.current;
    const figure = state.current.figureId;
    const root = frame && figure ? frame.figureRoot(figure) : null;
    if (!root) return null;
    const pin = capturePin(root, effector);
    if (pin) pinChains.current.set(`${figure}:${effector}`, chainKey(root, effector));
    return pin;
  }, []);

  useEffect(() => link.connect({ frame: onFrame, blocked: pointerBlocked, moveJoint, capturePin: pinHere }), [link, onFrame, pointerBlocked, moveJoint, pinHere]);

  useEffect(() => {
    const element = wrap.current;
    if (!element) return;
    const local = (event: PointerEvent | MouseEvent) => {
      const canvas = frameRef.current?.canvas;
      if (!canvas) return null;
      const bounds = canvas.getBoundingClientRect();
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top, canvas };
    };
    /** The point under the pointer: a point drawn under it beats a nearby one, then the higher one, then the nearer. */
    const hitTest = (x: number, y: number, touch: boolean): Dot | null => {
      let best: { dot: Dot; inside: boolean; distance: number } | null = null;
      for (const dot of state.current.dots) {
        const at = screen.current.get(dot.id);
        if (!at) continue;
        const distance = Math.hypot(at.x - x, at.y - y);
        if (distance > dot.radius + DOT_HIT_PAD[touch ? 1 : 0]) continue;
        const inside = distance <= dot.radius * dotScale.current + 1;
        if (!best || (inside && !best.inside) || (inside === best.inside && (dot.priority > best.dot.priority || (dot.priority === best.dot.priority && distance < best.distance)))) best = { dot, inside, distance };
      }
      return best?.dot ?? null;
    };
    /** An arrow under the pointer (points come first: they win where both are). */
    const arrowAt = (x: number, y: number, touch: boolean): 0 | 1 | 2 | null => {
      let best: { axis: 0 | 1 | 2; distance: number } | null = null;
      for (const arrow of arrowScreen.current) {
        const distance = segmentDistance(x, y, ...arrow.from, ...arrow.to);
        if (distance <= ARROW_HIT[touch ? 1 : 0] && (!best || distance < best.distance)) best = { axis: arrow.axis, distance };
      }
      return best?.axis ?? null;
    };
    const setArrowHover = (axis: 0 | 1 | 2 | null) => {
      if (hoveredAxis.current === axis) return;
      if (hoveredAxis.current !== null) [arrowX, arrowY, arrowZ][hoveredAxis.current].current?.removeAttribute("data-hover");
      hoveredAxis.current = axis;
      if (axis !== null) [arrowX, arrowY, arrowZ][axis].current?.setAttribute("data-hover", "");
    };
    const setHover = (id: UltimateJointId | null, dot: Dot | null, axis: 0 | 1 | 2 | null = null) => {
      setArrowHover(axis);
      element.style.cursor = axis !== null ? "grab" : !dot ? "" : dot.draggable ? "grab" : "pointer";
      if (hovered.current === id) { state.current.onPointActive(!!id || axis !== null); return; }
      if (hovered.current) dotRefs.current.get(hovered.current)?.removeAttribute("data-hover");
      hovered.current = id;
      if (id) dotRefs.current.get(id)?.setAttribute("data-hover", "");
      if (tip.current) tip.current.textContent = dot ? `${jointDisplayName(dot.id)} · ${dot.draggable ? `끌어서 ${dot.id === "root" ? "몸 전체 " : ""}옮기기 · 눌러서 선택` : "눌러서 선택"}` : "";
      placeTip(tip.current, id ? screen.current.get(id) : undefined);
      state.current.onPointActive(!!id || axis !== null);
    };
    const ray = (x: number, y: number, frame: SceneFrame) => {
      const caster = new THREE.Raycaster();
      caster.setFromCamera(new THREE.Vector2(x / frame.canvas.clientWidth * 2 - 1, -(y / frame.canvas.clientHeight) * 2 + 1), frame.camera);
      return caster.ray;
    };
    const select = (id: UltimateJointId) => {
      const figureId = state.current.figureId;
      if (figureId && state.current.selected !== id) state.current.onSelect({ figureId, bone: id });
    };
    /** One drag step at most per frame: the latest pointer position wins. */
    const step = (current: Press) => {
      const drag = current.drag;
      const frame = frameRef.current;
      const figureId = state.current.figureId;
      const root = frame && figureId ? frame.figureRoot(figureId) : null;
      if (drag) drag.frame = 0;
      const at = drag?.pending;
      if (!drag || !at || !frame || !root) return;
      drag.pending = null;
      const id = current.id ?? state.current.selected;
      if (!id) return;
      const pointer = ray(at.x, at.y, frame);
      let point: THREE.Vector3 | null;
      if (drag.axis) {
        const t = axisParameter(pointer.origin.toArray(), pointer.direction.toArray(), drag.axis.origin.toArray(), drag.axis.direction.toArray());
        point = t === null ? null : drag.axis.origin.clone().addScaledVector(drag.axis.direction, t - drag.axis.start);
      } else point = pointer.intersectPlane(drag.plane, new THREE.Vector3())?.add(drag.offset) ?? null;
      if (point) apply(drag, root, id, point);
    };

    const onDown = (event: PointerEvent) => {
      if (!state.current.shown || event.target !== frameRef.current?.canvas) return;
      if (press.current) {
        // A second finger: give the gesture to the camera unless a point is already being dragged.
        if (!press.current.drag) { press.current = null; setHover(null, null); }
        return;
      }
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const at = local(event);
      if (!at) return;
      const touch = event.pointerType !== "mouse";
      const dot = hitTest(at.x, at.y, touch);
      const axis = dot ? null : arrowAt(at.x, at.y, touch);
      if (!dot && axis === null) return;
      press.current = { id: dot?.id ?? null, axis, pointerId: event.pointerId, x: at.x, y: at.y, touch, draggable: dot ? dot.draggable : true, moved: false, drag: null };
      setHover(dot?.id ?? null, dot, axis);
      if (!press.current.draggable) return; // The press reaches the camera: dragging from here turns the view.
      event.stopPropagation();
      event.preventDefault();
      element.setPointerCapture(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
      const current = press.current;
      if (!current) {
        if (!state.current.shown || event.buttons !== 0 || event.target !== frameRef.current?.canvas) { if (event.buttons === 0) setHover(null, null); return; }
        const at = local(event);
        const touch = event.pointerType !== "mouse";
        const dot = at ? hitTest(at.x, at.y, touch) : null;
        setHover(dot?.id ?? null, dot, at && !dot ? arrowAt(at.x, at.y, touch) : null);
        return;
      }
      if (event.pointerId !== current.pointerId) return;
      const at = local(event);
      if (!at) return;
      if (!current.moved && Math.hypot(at.x - current.x, at.y - current.y) >= DRAG_THRESHOLD[current.touch ? 1 : 0]) current.moved = true;
      if (!current.draggable) return;
      event.stopPropagation();
      const frame = frameRef.current;
      const figureId = state.current.figureId;
      const root = frame && figureId ? frame.figureRoot(figureId) : null;
      if (!current.moved || !frame || !root || !figureId) return;
      if (!current.drag) {
        // Pressing an unselected point and dragging selects it as the drag starts (개발 전달 v1.1 §4).
        if (current.id) select(current.id);
        const id = current.id ?? state.current.selected;
        const drag = id ? startDrag(root, id, frame.camera) : null;
        if (!id || !drag) return;
        const origin = bone(root, id)!.getWorldPosition(new THREE.Vector3());
        const pressed = ray(current.x, current.y, frame);
        if (current.axis !== null) {
          const direction = WORLD_AXES[current.axis].clone();
          const start = axisParameter(pressed.origin.toArray(), pressed.direction.toArray(), origin.toArray(), direction.toArray());
          if (start === null) return;
          drag.axis = { direction, origin, start };
        } else {
          const hit = pressed.intersectPlane(drag.plane, new THREE.Vector3());
          drag.offset = hit ? origin.clone().sub(hit) : new THREE.Vector3();
        }
        current.drag = drag;
        element.style.cursor = "grabbing";
        placeTip(tip.current, undefined);
      }
      current.drag.pending = { x: at.x, y: at.y };
      if (!current.drag.frame) current.drag.frame = requestAnimationFrame(() => step(current));
    };
    const finish = (current: Press) => {
      const drag = current.drag;
      if (!drag) return;
      if (drag.frame) cancelAnimationFrame(drag.frame);
      step(current); // the last position, if a frame had not taken it yet
      const frame = frameRef.current;
      const figureId = state.current.figureId;
      const root = frame && figureId ? frame.figureRoot(figureId) : null;
      const id = current.id ?? state.current.selected;
      if (root && id) commit(drag, root, id);
    };
    const onUp = (event: PointerEvent) => {
      const current = press.current;
      if (!current || event.pointerId !== current.pointerId) return;
      press.current = null;
      finish(current);
      target.current = null;
      if (current.draggable) {
        event.stopPropagation();
        if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
      }
      if (!current.moved) {
        if (current.id) select(current.id);
        // The 3D scene reads a click on empty space as "clear the selection": keep this one from reaching it.
        suppressClick.current = true;
        setTimeout(() => { suppressClick.current = false; }, 0);
      }
      setHover(null, null);
    };
    const onClick = (event: MouseEvent) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      event.stopPropagation();
    };
    const onLeave = () => { if (!press.current) setHover(null, null); };
    finishRef.current = () => { const current = press.current; press.current = null; if (current) finish(current); };
    element.addEventListener("pointerdown", onDown, true);
    element.addEventListener("pointermove", onMove, true);
    element.addEventListener("pointerup", onUp, true);
    element.addEventListener("pointercancel", onUp, true);
    element.addEventListener("click", onClick, true);
    element.addEventListener("pointerleave", onLeave);
    return () => {
      element.removeEventListener("pointerdown", onDown, true);
      element.removeEventListener("pointermove", onMove, true);
      element.removeEventListener("pointerup", onUp, true);
      element.removeEventListener("pointercancel", onUp, true);
      element.removeEventListener("click", onClick, true);
      element.removeEventListener("pointerleave", onLeave);
    };
  }, [apply, commit, startDrag]);

  // Going inactive mid-gesture (result view, figure removed) ends the drag where it is and drops the hover hint.
  useEffect(() => {
    if (shown) return;
    finishRef.current();
    target.current = null;
    placeTip(tip.current, undefined);
    if (hovered.current || hoveredAxis.current !== null) { hovered.current = null; hoveredAxis.current = null; onPointActive(false); }
    if (wrap.current) wrap.current.style.cursor = "";
  }, [shown, onPointActive]);

  return <div ref={wrap} className="absolute inset-0">
    {children}
    <svg ref={svg} aria-hidden="true" data-joint-overlay="" className="pointer-events-none absolute inset-0 z-[2] h-full w-full overflow-visible" style={{ display: "none" }}>
      {shown && <>
        {/* Limb segments, widest at the joint that moves them; the rest of the skeleton as thin lines. */}
        <g opacity={0.5}>
          {SKELETON_SEGMENTS.map((segment, index) => segment.taper && <path key={index} data-bone={`${segment.from}-${segment.to}`} fill={SIDE_COLOR[segment.side]}
            ref={(path) => { if (path) segmentRefs.current.set(index, path); else segmentRefs.current.delete(index); }} />)}
        </g>
        <g opacity={0.6} strokeLinecap="round">
          {SKELETON_SEGMENTS.map((segment, index) => !segment.taper && <line key={index} data-bone={`${segment.from}-${segment.to}`} stroke={SIDE_COLOR[segment.side]}
            ref={(line) => { if (line) segmentRefs.current.set(index, line); else segmentRefs.current.delete(index); }} />)}
        </g>
        {/* Out of reach: a dashed line from the real hand or foot to the target and a dashed ring (r 12) there. */}
        <line ref={targetLine} data-reach-line="" visibility="hidden" stroke="var(--danger)" strokeWidth={1.5} strokeDasharray="4 3" />
        <circle ref={targetRing} data-reach-target="" visibility="hidden" r={12} fill="none" stroke="var(--danger)" strokeWidth={2} strokeDasharray="4 3" />
        {dots.map((dot) => <g key={dot.id} data-joint-dot={dot.id} data-selected={dot.id === selected ? "" : undefined} visibility="hidden" className="group/dot"
          // W: what can be dragged stands out; the rest steps back (still selectable).
          data-movable={moveMode && dot.draggable ? "" : undefined} data-pinned={pinned.has(dot.id) ? (ik ? "" : "inactive") : undefined}
          opacity={moveMode && !dot.draggable && dot.id !== selected ? 0.45 : undefined}
          ref={(group) => { if (group) dotRefs.current.set(dot.id, group); else dotRefs.current.delete(dot.id); }}>
          {moveMode && dot.draggable && <circle r={dot.radius + 9} fill="white" fillOpacity={0.25} stroke="var(--accent)" strokeWidth={2} strokeDasharray="4 3" />}
          {dot.id === selected && <circle r={dot.radius + 5} fill="var(--accent)" opacity={0.3} />}
          {/* Hover: a soft halo in the point's own color. */}
          {dot.id !== selected && <circle r={dot.radius + 5} fill={SIDE_COLOR[dot.side]} className="opacity-0 group-data-[hover]/dot:opacity-35" />}
          {/* Drag targets (wrists and ankles in IK, the hips) carry a second outline. */}
          {dot.tier === "end" && <circle r={dot.radius + 3} fill="none" stroke={dot.id === selected ? "var(--accent)" : SIDE_COLOR[dot.side]} strokeWidth={2} opacity={0.85} />}
          <circle r={dot.radius} fill={dot.id === selected ? "var(--accent)" : SIDE_COLOR[dot.side]} stroke="white" strokeWidth={dot.tier === "finger" || dot.tier === "aux" ? 1.25 : 2} />
          {/* Pinned (자물쇠): a small lock at the top right; faded in FK, where pins rest. */}
          {pinned.has(dot.id) && <g transform={`translate(${dot.radius + 2} ${-dot.radius - 2})`} opacity={ik ? 1 : 0.45}>
            <circle r={7.5} fill="var(--foreground)" stroke="white" strokeWidth={1.25} />
            <rect x={-3} y={-0.75} width={6} height={4.5} rx={1} fill="white" />
            <path d="M-1.75 -0.75V-2.25a1.75 1.75 0 0 1 3.5 0V-0.75" stroke="white" strokeWidth={1.2} fill="none" />
          </g>}
        </g>)}
        {/* W: world-axis arrows on the selected movable point (X red, Y green, Z blue), one axis per drag. */}
        {arrows && <><AxisArrow axis={0} ref={arrowX} /><AxisArrow axis={1} ref={arrowY} /><AxisArrow axis={2} ref={arrowZ} /></>}
      </>}
    </svg>
    <div ref={tip} aria-hidden="true" data-point-tip="" className="pointer-events-none absolute left-0 top-0 z-[3] whitespace-nowrap rounded-md bg-[#403748]/90 px-2 py-1 text-[11px] text-white shadow" style={{ visibility: "hidden" }} />
  </div>;
}

/** Whether every bone of the figure has taken the angles in `joints` (missing = the rest pose). */
function sceneShows(root: THREE.Object3D, joints: Partial<Record<UltimateJointId, readonly number[]>> | undefined) {
  if (!joints) return false;
  for (const id of Object.keys(ULTIMATE_JOINTS) as UltimateJointId[]) {
    const node = bone(root, id);
    if (!node) continue;
    const want = joints[id] ?? [0, 0, 0];
    if (Math.abs(node.rotation.x - want[0]) > 1e-5 || Math.abs(node.rotation.y - want[1]) > 1e-5 || Math.abs(node.rotation.z - want[2]) > 1e-5) return false;
  }
  return true;
}

/** One W arrow (line, head, axis letter); the overlay writes its geometry every frame. */
function AxisArrow({ axis, ref }: { axis: 0 | 1 | 2; ref: Ref<SVGGElement> }) {
  return <g ref={ref} data-axis-arrow={AXIS_NAME[axis]} visibility="hidden" className="group/arrow" color={AXIS_COLOR[axis]}>
    <line stroke="currentColor" strokeLinecap="round" className="[stroke-width:3] group-data-[hover]/arrow:[stroke-width:5]" />
    <polygon fill="currentColor" stroke="white" strokeWidth={1} strokeLinejoin="round" />
    <text fill="currentColor" fontSize={11} fontWeight={600} textAnchor="middle" stroke="white" strokeWidth={3} paintOrder="stroke">{AXIS_NAME[axis]}</text>
  </g>;
}

/** Puts the hover label just above a point (below it near the top edge), inside the canvas; hides it without one. */
function placeTip(element: HTMLDivElement | null, at: { x: number; y: number } | undefined) {
  if (!element) return;
  if (!at || !element.textContent) { element.style.visibility = "hidden"; return; }
  const width = element.offsetWidth, height = element.offsetHeight;
  const room = element.parentElement?.clientWidth ?? width;
  const left = Math.min(Math.max(4, at.x - width / 2), Math.max(4, room - width - 4));
  const top = at.y - height - 18 < 4 ? at.y + 18 : at.y - height - 18;
  element.style.transform = `translate(${left.toFixed(0)}px, ${top.toFixed(0)}px)`;
  element.style.visibility = "visible";
}

/**
 * A limb segment as one shape: a circle of radius `r1` at `a` and of `r2` at `b`, joined by
 * their outer tangent lines (the body map's taper, in screen pixels).
 */
export function taperPath(a: readonly [number, number], b: readonly [number, number], r1: number, r2: number): string {
  const [ax, ay] = a;
  const [bx, by] = b;
  const d = Math.hypot(bx - ax, by - ay);
  if (d < r1 - r2 + 0.5) {
    // Seen end-on: the near circle covers the far one.
    return `M${(ax + r1).toFixed(1)} ${ay.toFixed(1)}a${r1.toFixed(1)} ${r1.toFixed(1)} 0 1 0 ${(-2 * r1).toFixed(1)} 0a${r1.toFixed(1)} ${r1.toFixed(1)} 0 1 0 ${(2 * r1).toFixed(1)} 0Z`;
  }
  const theta = Math.atan2(by - ay, bx - ax);
  const phi = Math.acos(Math.max(-1, Math.min(1, (r1 - r2) / d)));
  const at = (x: number, y: number, r: number, angle: number) => `${(x + r * Math.cos(angle)).toFixed(1)} ${(y + r * Math.sin(angle)).toFixed(1)}`;
  // Tangent points at theta ± phi; the far end's arc is the short way round, the near end's the long way.
  return `M${at(ax, ay, r1, theta + phi)}L${at(bx, by, r2, theta + phi)}A${r2.toFixed(1)} ${r2.toFixed(1)} 0 0 0 ${at(bx, by, r2, theta - phi)}L${at(ax, ay, r1, theta - phi)}A${r1.toFixed(1)} ${r1.toFixed(1)} 0 1 0 ${at(ax, ay, r1, theta + phi)}Z`;
}
