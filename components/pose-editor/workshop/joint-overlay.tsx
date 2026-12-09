"use client";

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import * as THREE from "three";
import type { SceneFrame } from "@/components/pose-editor/scene";
import { ULTIMATE_JOINTS, type UltimateJointId } from "@/lib/pose/ultimate-rig";
import { CONTROL_JOINTS, controlJoint, dotTier, groupJoints, jointDisplayName, type DotTier, type JointSide } from "@/lib/pose/ultimate-rig-controls-map";
import { BASE_DOTS, DOT_HIT_PAD, DOT_SIZE, DRAG_THRESHOLD, SKELETON_SEGMENTS, THIN_WIDTH } from "@/lib/pose/ultimate-rig-skeleton";
import { solveUltimateLimbIk, type UltimateEffector } from "@/lib/pose/ultimate-rig-ik";
import type { PoseState, Selection } from "@/types/pose";

const SIDE_COLOR: Record<JointSide, string> = { c: "var(--joint-center)", l: "var(--joint-left)", r: "var(--joint-right)" };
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

type Dot = { id: UltimateJointId; tier: DotTier; side: JointSide; radius: number; draggable: boolean; priority: number };
type Press = { id: UltimateJointId; pointerId: number; x: number; y: number; touch: boolean; draggable: boolean; moved: boolean; drag: { plane: THREE.Plane; offset: THREE.Vector3; origin: THREE.Vector3 } | null };
/**
 * Connects the 3D scene to the overlay: give `onFrame` and `pointerBlocked` to `PoseScene`
 * and the link to `JointOverlay`, which plugs its handlers in. Make one per canvas.
 */
export type OverlayLink = {
  onFrame: (frame: SceneFrame) => void;
  pointerBlocked: () => boolean;
  /** Plugs the overlay's handlers in; returns the unplug. */
  connect: (frame: (frame: SceneFrame) => void, blocked: () => boolean) => () => void;
};
export function createOverlayLink(): OverlayLink {
  let handlers: { frame: (frame: SceneFrame) => void; blocked: () => boolean } | null = null;
  return {
    onFrame: (frame) => handlers?.frame(frame),
    pointerBlocked: () => handlers?.blocked() ?? false,
    connect: (frame, blocked) => {
      const mine = { frame, blocked };
      handlers = mine;
      return () => { if (handlers === mine) handlers = null; };
    },
  };
}

type Props = {
  pose: PoseState;
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
  onRotateBone: (figureId: string, bone: string, rotation: [number, number, number]) => void;
  /** Off while the result shows or no new-rig figure is being edited: nothing is drawn or caught. */
  active: boolean;
  showPoints: boolean;
  showFingerPoints: boolean;
  ikDragging: boolean;
  limitJoints: boolean;
  /** W (move) mode: wrist and ankle points stand out, the other points step back. */
  moveMode: boolean;
  /** A point is hovered, pressed or dragged: the canvas hides its bottom hint line meanwhile. */
  onPointActive: (active: boolean) => void;
  link: OverlayLink;
  /** The 3D scene, wired to `link`. */
  children: ReactNode;
};

/**
 * Joint points and bone lines over the workroom's 3D scene, for the selected figure only.
 * DOM, never WebGL, so captures and generated images never contain them. Positions are
 * written straight to the SVG after every rendered frame (no React state per frame).
 *
 * Points catch the pointer themselves (hit test in pixels, before the 3D scene sees it):
 * a press selects; dragging a wrist or ankle point (with "손·발 점 드래그") moves the hand or
 * foot in the camera plane through the limb's IK. Dragging any other point turns the view,
 * and wheel / pinch always reach the camera.
 */
export function JointOverlay({ pose, selection, onSelect, onRotateBone, active, showPoints, showFingerPoints, ikDragging, limitJoints, moveMode, onPointActive, link, children }: Props) {
  const narrow = useNarrow();
  const ultimate = pose.figures.filter((figure) => figure.ultimateRigPose);
  // The selected figure; with nothing selected, the only new-rig figure (a 2-person scene waits for a pick).
  const figureId = selection && ultimate.some((figure) => figure.id === selection.figureId) ? selection.figureId
    : !selection && ultimate.length === 1 ? ultimate[0].id : null;
  const selected = selection?.figureId === figureId ? controlJoint(selection?.bone)?.id ?? null : null;
  const shown = active && !!figureId;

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
      const draggable = joint.kind === "end" && ikDragging;
      // Wrists and ankles are drag targets only while "손·발 점 드래그" is on (개발 전달 v1.1 §4).
      const tier = joint.kind === "end" && !ikDragging ? "main" : dotTier(id);
      const radius = DOT_SIZE[tier][narrow ? 1 : 0] / 2;
      return { id, tier, side: joint.side, radius, draggable, priority: id === selected ? 9 : PRIORITY[tier] };
    }).sort((a, b) => a.priority - b.priority);
  }, [shown, selected, showPoints, showFingerPoints, ikDragging, narrow]);

  // Everything the per-frame writer and the pointer handlers read, kept current without re-creating them.
  const state = useRef({ figureId, dots, selected, limitJoints, onSelect, onRotateBone, onPointActive, shown });
  useEffect(() => { state.current = { figureId, dots, selected, limitJoints, onSelect, onRotateBone, onPointActive, shown }; });

  const wrap = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const dotRefs = useRef(new Map<UltimateJointId, SVGGElement>());
  const segmentRefs = useRef(new Map<number, SVGElement>());
  const targetLine = useRef<SVGLineElement>(null);
  const frameRef = useRef<SceneFrame | null>(null);
  // Canvas-local pixel position of every drawn point, from the last frame.
  const screen = useRef(new Map<UltimateJointId, { x: number; y: number }>());
  // Points shrink (never their hit area) while the figure is small on screen, so they do not bury it.
  const dotScale = useRef(1);
  const nodes = useRef<{ root: THREE.Object3D | null; byName: Map<string, THREE.Object3D | null> }>({ root: null, byName: new Map() });
  const press = useRef<Press | null>(null);
  const hovered = useRef<UltimateJointId | null>(null);
  // The hovered point's name, next to the point (not in the canvas's bottom line, where it hid the Q/W/E bar).
  const tip = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);
  const target = useRef<{ start: THREE.Vector3; end: THREE.Vector3; reached: boolean } | null>(null);

  const onFrame = useCallback((frame: SceneFrame) => {
    frameRef.current = frame;
    const element = svg.current;
    const { figureId: id, dots: shownDots } = state.current;
    const root = id ? frame.figureRoot(id) : null;
    if (!element) return;
    if (!root || !state.current.shown) { element.style.display = "none"; screen.current.clear(); return; }
    element.style.display = "";
    if (nodes.current.root !== root) nodes.current = { root, byName: new Map() };
    const node = (name: string) => {
      const cache = nodes.current.byName;
      if (!cache.has(name)) cache.set(name, root.getObjectByName(name) ?? null);
      return cache.get(name)!;
    };
    const { camera, canvas } = frame;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const world = new THREE.Vector3();
    const project = (object: THREE.Object3D | null): [number, number] | null => {
      if (!object) return null;
      world.setFromMatrixPosition(object.matrixWorld).project(camera);
      if (!Number.isFinite(world.x) || world.z > 1 || world.z < -1) return null;
      return [(world.x + 1) / 2 * width, (1 - world.y) / 2 * height];
    };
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
    placeTip(tip.current, hovered.current && !press.current?.drag ? screen.current.get(hovered.current) : undefined);
    const line = targetLine.current;
    const aim = target.current;
    if (line) {
      const a = aim && projectVector(aim.start, camera, width, height);
      const b = aim && projectVector(aim.end, camera, width, height);
      if (aim && a && b) {
        line.setAttribute("visibility", "visible");
        line.setAttribute("x1", a[0].toFixed(1)); line.setAttribute("y1", a[1].toFixed(1));
        line.setAttribute("x2", b[0].toFixed(1)); line.setAttribute("y2", b[1].toFixed(1));
        line.setAttribute("stroke", aim.reached ? "var(--accent)" : "var(--danger)");
      } else line.setAttribute("visibility", "hidden");
    }
  }, []);

  const pointerBlocked = useCallback(() => !!press.current || !!hovered.current, []);
  useEffect(() => link.connect(onFrame, pointerBlocked), [link, onFrame, pointerBlocked]);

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
    const setHover = (id: UltimateJointId | null, dot: Dot | null) => {
      if (hovered.current === id) return;
      if (hovered.current) dotRefs.current.get(hovered.current)?.removeAttribute("data-hover");
      hovered.current = id;
      if (id) dotRefs.current.get(id)?.setAttribute("data-hover", "");
      element.style.cursor = !dot ? "" : dot.draggable ? "grab" : "pointer";
      if (tip.current) tip.current.textContent = dot ? `${jointDisplayName(dot.id)} · ${dot.draggable ? "끌어서 옮기기 · 눌러서 선택" : "눌러서 선택"}` : "";
      placeTip(tip.current, id ? screen.current.get(id) : undefined);
      state.current.onPointActive(!!id);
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
      if (!dot) return;
      press.current = { id: dot.id, pointerId: event.pointerId, x: at.x, y: at.y, touch, draggable: dot.draggable, moved: false, drag: null };
      setHover(dot.id, dot);
      if (!dot.draggable) return; // The press reaches the camera: dragging from here turns the view.
      event.stopPropagation();
      event.preventDefault();
      element.setPointerCapture(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
      const current = press.current;
      if (!current) {
        if (!state.current.shown || event.buttons !== 0 || event.target !== frameRef.current?.canvas) { if (event.buttons === 0) setHover(null, null); return; }
        const at = local(event);
        const dot = at ? hitTest(at.x, at.y, event.pointerType !== "mouse") : null;
        setHover(dot?.id ?? null, dot);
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
        // Pressing an unselected wrist and dragging selects it as the drag starts (개발 전달 v1.1 §4).
        select(current.id);
        const bone = root.getObjectByName(ULTIMATE_JOINTS[current.id].node);
        if (!bone) return;
        const origin = bone.getWorldPosition(new THREE.Vector3());
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(frame.camera.getWorldDirection(new THREE.Vector3()), origin);
        const hit = ray(current.x, current.y, frame).intersectPlane(plane, new THREE.Vector3());
        current.drag = { plane, offset: hit ? origin.clone().sub(hit) : new THREE.Vector3(), origin };
        element.style.cursor = "grabbing";
        placeTip(tip.current, undefined);
      }
      const point = ray(at.x, at.y, frame).intersectPlane(current.drag.plane, new THREE.Vector3());
      if (!point) return;
      point.add(current.drag.offset);
      const result = solveUltimateLimbIk(root, current.id as UltimateEffector, point, 0.01, state.current.limitJoints);
      for (const [joint, rotation] of Object.entries(result.rotations)) state.current.onRotateBone(figureId, joint, rotation);
      target.current = { start: current.drag.origin, end: point, reached: result.reached };
    };
    const onUp = (event: PointerEvent) => {
      const current = press.current;
      if (!current || event.pointerId !== current.pointerId) return;
      press.current = null;
      target.current = null;
      if (current.draggable) {
        event.stopPropagation();
        if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
      }
      if (!current.moved) {
        select(current.id);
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
  }, []);

  // Going inactive mid-gesture (result view, figure removed) drops the press and the hover hint.
  useEffect(() => {
    if (shown) return;
    press.current = null;
    target.current = null;
    placeTip(tip.current, undefined);
    if (hovered.current) { hovered.current = null; onPointActive(false); }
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
        <line ref={targetLine} visibility="hidden" strokeWidth={1.5} strokeDasharray="4 3" />
        {dots.map((dot) => <g key={dot.id} data-joint-dot={dot.id} data-selected={dot.id === selected ? "" : undefined} visibility="hidden" className="group/dot"
          // W: what can be dragged stands out; the rest steps back (still selectable).
          data-movable={moveMode && dot.draggable ? "" : undefined} opacity={moveMode && !dot.draggable && dot.id !== selected ? 0.45 : undefined}
          ref={(group) => { if (group) dotRefs.current.set(dot.id, group); else dotRefs.current.delete(dot.id); }}>
          {moveMode && dot.draggable && <circle r={dot.radius + 9} fill="white" fillOpacity={0.25} stroke="var(--accent)" strokeWidth={2} strokeDasharray="4 3" />}
          {dot.id === selected && <circle r={dot.radius + 5} fill="var(--accent)" opacity={0.3} />}
          {/* Hover: a soft halo in the point's own color. */}
          {dot.id !== selected && <circle r={dot.radius + 5} fill={SIDE_COLOR[dot.side]} className="opacity-0 group-data-[hover]/dot:opacity-35" />}
          {/* Drag targets (wrists and ankles while dragging is on, the hips) carry a second outline. */}
          {dot.tier === "end" && <circle r={dot.radius + 3} fill="none" stroke={dot.id === selected ? "var(--accent)" : SIDE_COLOR[dot.side]} strokeWidth={2} opacity={0.85} />}
          <circle r={dot.radius} fill={dot.id === selected ? "var(--accent)" : SIDE_COLOR[dot.side]} stroke="white" strokeWidth={dot.tier === "finger" || dot.tier === "aux" ? 1.25 : 2} />
        </g>)}
      </>}
    </svg>
    <div ref={tip} aria-hidden="true" data-point-tip="" className="pointer-events-none absolute left-0 top-0 z-[3] whitespace-nowrap rounded-md bg-[#403748]/90 px-2 py-1 text-[11px] text-white shadow" style={{ visibility: "hidden" }} />
  </div>;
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

function projectVector(point: THREE.Vector3, camera: THREE.Camera, width: number, height: number): [number, number] | null {
  const p = point.clone().project(camera);
  if (!Number.isFinite(p.x) || p.z > 1 || p.z < -1) return null;
  return [(p.x + 1) / 2 * width, (1 - p.y) / 2 * height];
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
