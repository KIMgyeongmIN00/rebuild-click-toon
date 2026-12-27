"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, type ThreeEvent } from "@react-three/fiber";
import { Billboard, Grid, Line, OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { createUltimateRigPose, ultimateRigPoseSchema, ULTIMATE_JOINTS, type UltimateJointId, type UltimateRigPose } from "@/lib/pose/ultimate-rig";
import { clampUltimateRotation, ULTIMATE_JOINT_LIMITS } from "@/lib/pose/ultimate-rig-limits";
import { chainFor, distributeChainRotation } from "@/lib/pose/head-chain";
import { jointDisplayName } from "@/lib/pose/ultimate-rig-controls-map";
import { applySquat, clampFigureScale, groundRootOffset } from "@/lib/pose/ultimate-rig-commands";
import { solveUltimateLimbIk, type UltimateEffector } from "@/lib/pose/ultimate-rig-ik";
import { lowestVertexY } from "@/lib/pose/ultimate-rig-grounding";
import { z } from "zod";
import { RigCanvasHelp } from "./rig-canvas-help";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { MAX_FIGURES } from "@/types/pose";
import { CANVAS_SURROUND, RIG_POINT, RIG_TARGET_MISSED } from "@/lib/pose/canvas-colors";
import { Button } from "@/components/ui/button";

const STORAGE_KEY = "clicktoon:ultimate-bony:studio:v2";
const PREVIOUS_STORAGE_KEY = "clicktoon:ultimate-bony:studio:v1";
const studioSchema = z.object({ poses: z.array(ultimateRigPoseSchema).min(1).max(MAX_FIGURES), scales: z.array(z.number().finite()).optional(), depths: z.array(z.number().finite()).optional(), offsets: z.array(z.number().finite()).optional() }).strict();
const ids = Object.keys(ULTIMATE_JOINTS) as UltimateJointId[];
// Large body joints remain reachable without covering the screen in handles.
// Fingers are intentionally available through the precision controls only.
const interactiveIds: UltimateJointId[] = ["root", "chest", "neck", "head", "shoulder_l", "elbow_l", "wrist_l", "shoulder_r", "elbow_r", "wrist_r", "hip_l", "knee_l", "ankle_l", "hip_r", "knee_r", "ankle_r"];

type TargetDrag = (scene: THREE.Object3D, figure: number, joint: UltimateJointId, worldTarget: THREE.Vector3) => boolean;
type Axis = 0 | 1 | 2;
const axisColors = ["#ff0000", "#00ff00", "#0000ff"] as const;
const RING_POINTS = Array.from({ length: 65 }, (_, i) => [Math.cos(i / 64 * Math.PI * 2), Math.sin(i / 64 * Math.PI * 2), 0] as [number, number, number]);
const axisVectors = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)] as const;
const effectors: UltimateJointId[] = ["wrist_l", "wrist_r", "ankle_l", "ankle_r"];

// XYZ Euler channels rotate around the parent X, then the rotated Y and Z axes.
function worldRotationAxis(bone: THREE.Object3D, axis: Axis) {
  const direction = axisVectors[axis].clone();
  if (axis === 2) direction.applyAxisAngle(axisVectors[1], bone.rotation.y);
  if (axis > 0) direction.applyAxisAngle(axisVectors[0], bone.rotation.x);
  if (bone.parent) direction.applyQuaternion(bone.parent.getWorldQuaternion(new THREE.Quaternion()));
  return direction.normalize();
}

/** Rotation ring radius and grab thickness, in model meters: knuckles and toes get small rings. */
function ringSize(id: UltimateJointId): [number, number] {
  if (/^(thumb|finger)/.test(id)) return [0.06, 0.012];
  if (id.startsWith("toes_")) return [0.1, 0.018];
  return [0.18, 0.025];
}

export function UltimateRigFigure({ pose, x, index, figureScale, groundScale = 1, isDragging, showPoints, ikDragging, limitJoints, interactive = true, selectedJoint = null, hasLockedJoint = false, handles: handleMode = "points", onSelect, onHoverJoint, onRotate, onDragging, onTargetDrag, onHint, tint }: { pose: UltimateRigPose; x: number; index: number; figureScale: number; groundScale?: number; isDragging: boolean; showPoints: boolean; ikDragging: boolean; limitJoints: boolean; interactive?: boolean; selectedJoint?: UltimateJointId | null; hasLockedJoint?: boolean; /** "points": 3D points for the main joints (default). "selected-rings": only the selected joint's rotation rings, any joint; the page draws its own points. */ handles?: "points" | "selected-rings"; onSelect: (index: number, joint: UltimateJointId) => void; onHoverJoint?: (index: number, joint: UltimateJointId) => void; onRotate: (index: number, joint: UltimateJointId, rotation: [number, number, number]) => void; onDragging: (dragging: boolean) => void; onTargetDrag?: TargetDrag; onHint: (hint: string | null) => void; /** Recolors the body, e.g. to tell people apart in a preview. */ tint?: string }) {
  const ringsOnly = handleMode === "selected-rings";
  const handleIds = ringsOnly ? (selectedJoint ? [selectedJoint] : []) : interactiveIds;
  const gltf = useGLTF("/models/ultimate-bony.glb");
  const handles = useRef(new Map<UltimateJointId, THREE.Group>());
  const rings = useRef(new Map<string, THREE.Mesh>());
  const handleGroup = useRef<THREE.Group>(null);
  const content = useRef<THREE.Group>(null);
  const groundDirty = useRef(true);
  const removeNativeDrag = useRef<(() => void) | null>(null);
  const drag = useRef<{ id: UltimateJointId; x: number; y: number; rotation: [number, number, number]; chainStart: Partial<Record<UltimateJointId, [number, number, number]>>; pointerId: number; plane: THREE.Plane; offset: THREE.Vector3; axis: Axis | null; screenDirection: "x" | "y" | null; origin: THREE.Vector3 } | null>(null);
  const [hovered, setHovered] = useState<UltimateJointId | null>(null);
  const [hoveredAxis, setHoveredAxis] = useState<Axis | null>(null);
  const [activeHandle, setActiveHandle] = useState<{ id: UltimateJointId; axis: Axis | null } | null>(null);
  const [targetLine, setTargetLine] = useState<{ start: [number, number, number]; end: [number, number, number]; reached: boolean } | null>(null);
  const jointHint = (id: UltimateJointId) => `${jointDisplayName(id)} · ${effectors.includes(id) && ikDragging ? "드래그하여 이동 · 링으로 회전" : "클릭하여 선택 · 링으로 회전"}`;
  useEffect(() => () => removeNativeDrag.current?.(), []);
  const { scene, scale, offset } = useMemo(() => {
    const scene = cloneSkinned(gltf.scene);
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const scale = 1.7 / (size.y || 1);
    const offset: [number, number, number] = [-center.x * scale, -box.min.y * scale, -center.z * scale];
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      // Clones share materials with the cached model: tint a private copy.
      if (!tint) return;
      const recolor = (material: THREE.Material) => {
        const copy = material.clone();
        if ("color" in copy && copy.color instanceof THREE.Color) copy.color.set(tint);
        return copy;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(recolor) : recolor(mesh.material);
    });
    return { scene, scale, offset };
  }, [gltf.scene, tint]);
  useEffect(() => {
    for (const id of ids) {
      const node = scene.getObjectByName(ULTIMATE_JOINTS[id].node);
      if (node) node.rotation.set(...(pose.joints[id] ?? [0, 0, 0]), "XYZ");
    }
    groundDirty.current = true;
  }, [pose, scene, figureScale, groundScale]);
  useFrame(() => {
    const group = handleGroup.current;
    const body = content.current;
    if (!group || !body) return;
    if (groundDirty.current) {
      body.position.y = 0;
      // Refresh ancestors first, then invoke SkinnedMesh.updateMatrixWorld so its
      // bindMatrixInverse matches the reset position before sampling vertices.
      scene.updateWorldMatrix(true, false);
      scene.updateMatrixWorld(true);
      const lowest = lowestVertexY(scene);
      if (Number.isFinite(lowest)) {
        const parentY = body.parent?.getWorldPosition(new THREE.Vector3()).y ?? 0;
        const worldScale = body.parent?.getWorldScale(new THREE.Vector3()).y ?? 1;
        body.position.y = groundRootOffset([lowest - parentY]) / (worldScale || 1);
      }
      groundDirty.current = false;
    }
    group.updateWorldMatrix(true, false);
    scene.updateWorldMatrix(true, true);
    for (const [id, handle] of handles.current) {
      const bone = scene.getObjectByName(ULTIMATE_JOINTS[id].node);
      if (!bone) continue;
      group.worldToLocal(bone.getWorldPosition(handle.position));
      for (const axis of [0, 1, 2] as const) {
        const ring = rings.current.get(`${id}:${axis}`);
        if (!ring) continue;
        const axisWorld = worldRotationAxis(bone, axis);
        axisWorld.applyQuaternion(group.getWorldQuaternion(new THREE.Quaternion()).invert());
        ring.quaternion.setFromUnitVectors(axisVectors[2], axisWorld);
      }
    }
  });
  function begin(event: ThreeEvent<PointerEvent>, id: UltimateJointId, axis: Axis | null = null) {
    event.stopPropagation();
    if (drag.current || isDragging) return;
    // Edge-on rings project across the center. Give the central drag handle
    // priority there, regardless of which 3D surface the ray hits first.
    if (axis !== null) {
      const node = scene.getObjectByName(ULTIMATE_JOINTS[id].node);
      const canvas = event.nativeEvent.target;
      if (node && canvas instanceof HTMLCanvasElement) {
        const bounds = canvas.getBoundingClientRect();
        const projected = node.getWorldPosition(new THREE.Vector3()).project(event.camera);
        const centerX = bounds.left + (projected.x + 1) * bounds.width / 2;
        const centerY = bounds.top + (1 - projected.y) * bounds.height / 2;
        if (Math.hypot(event.clientX - centerX, event.clientY - centerY) < 9) axis = null;
      }
    }
    setHovered(id);
    setHoveredAxis(axis);
    onSelect(index, id);
    if (axis === null && (!effectors.includes(id) || !ikDragging)) return;
    setActiveHandle({ id, axis });
    onDragging(true);
    const position = scene.getObjectByName(ULTIMATE_JOINTS[id].node)?.getWorldPosition(new THREE.Vector3()) ?? event.point.clone();
    const view = event.camera.getWorldDirection(new THREE.Vector3());
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(view, position);
    const hit = event.ray.intersectPlane(plane, new THREE.Vector3());
    // The head ring hands overflow to the neck (QA-07); every move restarts from these drag-start rotations.
    const chainStart = Object.fromEntries((chainFor(id) ?? []).map((joint) => [joint, [...(pose.joints[joint] ?? [0, 0, 0])]]));
    drag.current = { id, x: event.clientX, y: event.clientY, rotation: [...(pose.joints[id] ?? [0, 0, 0])], chainStart, pointerId: event.pointerId, plane, offset: hit ? position.clone().sub(hit) : new THREE.Vector3(), axis, screenDirection: null, origin: position.clone() };
    const captureTarget = event.target as Element;
    captureTarget.setPointerCapture(event.pointerId);
    {
      // Ring turns are taken once per frame (the latest pointer wins; each turn restarts from the drag's start).
      let pending: PointerEvent | null = null;
      let frame = 0;
      const rotateTo = (pointer: PointerEvent) => {
        const current = drag.current;
        if (!current || current.axis === null) return;
        const dx = pointer.clientX - current.x;
        const dy = pointer.clientY - current.y;
        if (!current.screenDirection && Math.max(Math.abs(dx), Math.abs(dy)) >= 2) current.screenDirection = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
        if (!current.screenDirection) return;
        const delta = (current.screenDirection === "x" ? dx : -dy) * 0.01;
        const chain = limitJoints ? chainFor(current.id) : null;
        if (chain) {
          // One pointer event, several joints: React batches these into one state (and one undo step).
          for (const [joint, rotation] of Object.entries(distributeChainRotation(chain, current.chainStart, current.axis, delta))) onRotate(index, joint as UltimateJointId, rotation);
          return;
        }
        const next: [number, number, number] = [...current.rotation];
        next[current.axis] += delta;
        onRotate(index, current.id, limitJoints ? clampUltimateRotation(current.id, next) : next);
      };
      const onNativeMove = (pointer: PointerEvent) => {
        const current = drag.current;
        if (!current || current.axis === null || pointer.pointerId !== current.pointerId) return;
        pending = pointer;
        if (!frame) frame = requestAnimationFrame(() => {
          frame = 0;
          const latest = pending;
          pending = null;
          if (latest) rotateTo(latest);
        });
      };
      const cleanup = () => {
        if (frame) cancelAnimationFrame(frame);
        if (pending) { rotateTo(pending); pending = null; }
        frame = 0;
        window.removeEventListener("pointermove", onNativeMove, true);
        window.removeEventListener("pointerup", onNativeEnd, true);
        window.removeEventListener("pointercancel", onNativeEnd, true);
        removeNativeDrag.current = null;
      };
      const onNativeEnd = (pointer: PointerEvent) => {
        if (drag.current?.pointerId !== pointer.pointerId) return;
        if (pending) { rotateTo(pending); pending = null; }
        drag.current = null;
        setActiveHandle(null);
        setHoveredAxis(null);
        setHovered(null);
        setTargetLine(null);
        onHint(null);
        onDragging(false);
        if (captureTarget.hasPointerCapture(pointer.pointerId)) captureTarget.releasePointerCapture(pointer.pointerId);
        cleanup();
      };
      removeNativeDrag.current = cleanup;
      window.addEventListener("pointermove", onNativeMove, true);
      window.addEventListener("pointerup", onNativeEnd, true);
      window.addEventListener("pointercancel", onNativeEnd, true);
    }
  }
  function move(event: ThreeEvent<PointerEvent>) {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    event.stopPropagation();
    if (current.axis !== null) return; // Ring movement is tracked at window level, including outside the canvas.
    if (onTargetDrag && effectors.includes(current.id)) {
      const target = event.ray.intersectPlane(current.plane, new THREE.Vector3());
      if (target && handleGroup.current) {
        target.add(current.offset);
        const reached = onTargetDrag(scene, index, current.id, target);
        const start = handleGroup.current.worldToLocal(current.origin.clone()).toArray() as [number, number, number];
        const end = handleGroup.current.worldToLocal(target.clone()).toArray() as [number, number, number];
        setTargetLine({ start, end, reached });
      }
      return;
    }
  }
  function end(event: ThreeEvent<PointerEvent>) {
    if (!drag.current || event.pointerId !== drag.current.pointerId) return;
    event.stopPropagation();
    removeNativeDrag.current?.();
    drag.current = null;
    setActiveHandle(null);
    setHoveredAxis(null);
    setHovered(null);
    setTargetLine(null);
    onHint(null);
    onDragging(false);
    (event.target as Element).releasePointerCapture(event.pointerId);
  }
  return <group position={[x, 0, 0]}>
    {/* The workroom's joint overlay re-grounds a pose it changes on the live model during a drag. */}
    <group ref={content} scale={figureScale} userData={{ model: scene, reground: () => { groundDirty.current = true; } }}><group position={offset} scale={scale}><primitive object={scene} /></group></group>
    <group ref={handleGroup} visible={interactive} userData={{ captureHide: true }}>
      {targetLine && <><Line points={[targetLine.start, targetLine.end]} color={targetLine.reached ? RIG_POINT : RIG_TARGET_MISSED} lineWidth={1.5} transparent opacity={0.8} depthTest={false} /><mesh position={targetLine.end}><sphereGeometry args={[0.045, 12, 12]} /><meshBasicMaterial color={targetLine.reached ? RIG_POINT : RIG_TARGET_MISSED} depthTest={false} /></mesh></>}
      {handleIds.map((id) => <group key={id} ref={(group) => { if (group) handles.current.set(id, group); else handles.current.delete(id); }}
      onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      {/* Keep the joint active while the pointer moves between its center and rotation rings. */}
      {!ringsOnly && <><mesh onPointerOver={() => { if (!isDragging && !drag.current && (!hasLockedJoint || selectedJoint === id)) { setHovered(id); onHint(jointHint(id)); } }} onPointerOut={() => { if (!isDragging && !drag.current) { setHovered((previous) => previous === id ? null : previous); setHoveredAxis(null); onHint(null); } }}>
        <sphereGeometry args={[0.23, 16, 12]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <mesh visible={!isDragging || (activeHandle?.id === id && activeHandle.axis === null)} onPointerOver={(event) => { if (!isDragging && !drag.current) { event.stopPropagation(); setHovered(id); onHoverJoint?.(index, id); setHoveredAxis(null); onHint(jointHint(id)); } }} onPointerDown={(event) => begin(event, id)}>
        <sphereGeometry args={[0.085, 16, 12]} /><meshBasicMaterial color={RIG_POINT} transparent opacity={effectors.includes(id) && ikDragging ? (hovered === id || selectedJoint === id ? 0.8 : showPoints ? 0.45 : 0) : 0} depthWrite={false} depthTest={false} />
        {(!effectors.includes(id) || !ikDragging) && <Billboard><mesh raycast={() => null}><ringGeometry args={[0.045, 0.062, 24]} /><meshBasicMaterial color={RIG_POINT} transparent opacity={hovered === id || selectedJoint === id ? 0.9 : showPoints ? 0.5 : 0} depthWrite={false} depthTest={false} /></mesh></Billboard>}
      </mesh></>}
      {(hovered === id || selectedJoint === id) && axisVectors.map((_, axisIndex) => {
        const axis = axisIndex as Axis;
        const [min, max] = ULTIMATE_JOINT_LIMITS[id][axis];
        if (limitJoints && min === max) return null;
        const highlighted = activeHandle?.id === id ? activeHandle.axis === axis : hoveredAxis === axis;
        return <mesh key={axis} visible={!isDragging || (activeHandle?.id === id && activeHandle.axis === axis)} ref={(mesh) => { if (mesh) rings.current.set(`${id}:${axis}`, mesh); else rings.current.delete(`${id}:${axis}`); }} onPointerOver={(event) => { if (!isDragging && !drag.current) { event.stopPropagation(); setHoveredAxis(axis); onHint(jointHint(id)); } }} onPointerOut={() => { if (!drag.current) setHoveredAxis((previous) => previous === axis ? null : previous); }} onPointerDown={(event) => begin(event, id, axis)}>
          <torusGeometry args={[ringSize(id)[0], ringSize(id)[1], 8, 48]} /><meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false} />
          <group scale={ringSize(id)[0]} raycast={() => null}><Line points={RING_POINTS} color={axisColors[axis]} lineWidth={highlighted ? 2 : 1.25} transparent opacity={highlighted ? 1 : 0.7} depthTest={false} raycast={() => null} /></group>
        </mesh>;
      })}
    </group>)}</group>
  </group>;
}

/** New-rig state is intentionally separate from legacy pose storage and presets. */
export function UltimateRigStudio() {
  const [poses, setPoses] = useState<UltimateRigPose[]>(() => [createUltimateRigPose()]);
  const [scales, setScales] = useState([1]);
  const [depths, setDepths] = useState([0]);
  const [offsets, setOffsets] = useState([0]);
  const [selected, setSelected] = useState(0);
  const [joint, setJoint] = useState<UltimateJointId>("elbow_l");
  const [lockedJoint, setLockedJoint] = useState<{ figure: number; joint: UltimateJointId } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [showPoints, setShowPoints] = useState(false);
  const [ikDragging, setIkDragging] = useState(true);
  const [limitJoints, setLimitJoints] = useState(true);
  const [message, setMessage] = useState("기존 작업실의 포즈 데이터와 별도로 저장됩니다.");
  const [hint, setHint] = useState<string | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirm();
  const rotation = poses[selected]?.joints[joint] ?? [0, 0, 0];

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape" && !dragging) setLockedJoint(null); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dragging]);

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ poses, scales, depths, offsets }));
      setMessage("새 모델 포즈를 이 브라우저에 저장했습니다.");
    } catch { setMessage("저장하지 못했습니다. 브라우저 저장 공간이나 설정을 확인해 주세요."); }
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(PREVIOUS_STORAGE_KEY);
      if (!raw) { setMessage("저장된 새 모델 포즈가 없습니다."); return; }
      const parsed = studioSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) { setMessage("저장 데이터 형식이 올바르지 않아 불러오지 않았습니다."); return; }
      const constrained = parsed.data.poses.map((pose) => ({
        ...pose,
        joints: Object.fromEntries(Object.entries(pose.joints).map(([id, rotation]) => [
          id, limitJoints ? clampUltimateRotation(id as UltimateJointId, rotation) : rotation,
        ])),
      }));
      setPoses(constrained);
      setScales(constrained.map((_, index) => clampFigureScale(parsed.data.scales?.[index] ?? 1).applied));
      setDepths(constrained.map((_, index) => Math.max(0, Math.min(1, parsed.data.depths?.[index] ?? 0))));
      setOffsets(constrained.map((_, index) => Math.max(-2, Math.min(2, parsed.data.offsets?.[index] ?? 0))));
      setSelected(0);
      setMessage(limitJoints ? "새 모델 포즈를 불러왔습니다. 범위를 벗어난 관절은 실험용 제한값에 맞췄습니다." : "새 모델 포즈를 제한 없이 불러왔습니다.");
    } catch { setMessage("저장 데이터를 읽지 못했습니다. 기존 데이터는 유지됩니다."); }
  }

  function setAxis(axis: number, degrees: number) {
    setPoses((current) => current.map((pose, index) => {
      if (index !== selected) return pose;
      const next: [number, number, number] = [...(pose.joints[joint] ?? [0, 0, 0])];
      const [min, max] = ULTIMATE_JOINT_LIMITS[joint][axis];
      next[axis] = (limitJoints ? Math.max(min, Math.min(max, degrees)) : degrees) * Math.PI / 180;
      return { ...pose, joints: { ...pose.joints, [joint]: next } };
    }));
  }

  function rotateJoint(index: number, id: UltimateJointId, rotation: [number, number, number]) {
    setPoses((current) => current.map((pose, figureIndex) => figureIndex === index
      ? { ...pose, joints: { ...pose.joints, [id]: rotation } } : pose));
  }

  const targetDrag: TargetDrag = (scene, index, id, target) => {
    const result = solveUltimateLimbIk(scene, id as UltimateEffector, target, 0.01, limitJoints);
    setPoses((current) => current.map((pose, figureIndex) => figureIndex === index
      ? { ...pose, joints: { ...pose.joints, ...result.rotations } } : pose));
    setMessage(result.reached ? "목표 위치로 움직였습니다." : `목표에 닿지 못했습니다 (거리 ${result.distance.toFixed(2)}).`);
    return result.reached;
  };

  async function setFigureCount(count: number) {
    if (!Number.isInteger(count) || count < 1 || count > MAX_FIGURES) return;
    if (count < poses.length && !(await confirm({
      title: "인물 수를 줄일까요?",
      description: "제외되는 인물의 현재 포즈가 사라져요.",
      confirmLabel: "줄이기",
      tone: "danger",
    }))) return;
    setPoses((current) => count < current.length ? current.slice(0, count) : [...current, ...Array.from({ length: count - current.length }, createUltimateRigPose)]);
    setScales((current) => Array.from({ length: count }, (_, i) => current[i] ?? 1));
    setDepths((current) => Array.from({ length: count }, (_, i) => current[i] ?? 0));
    setOffsets((current) => Array.from({ length: count }, (_, i) => current[i] ?? 0));
    setSelected(0);
  }
  function setFigureScale(scale: number) {
    setScales((current) => current.map((value, index) => index === selected ? clampFigureScale(scale).applied : value));
  }

  function setSquat(depth: number) {
    setDepths((current) => current.map((value, index) => index === selected ? depth : value));
    setPoses((current) => current.map((pose, index) => index === selected ? applySquat(pose, depth, { upperLeg: 1.9094, lowerLeg: 2.0141, lowerRestPitch: Math.atan2(0.1135, 2.0109) }).pose : pose));
    setMessage("높이 조절은 선택 인물의 양쪽 다리 각도를 변경합니다.");
  }

  return <main className="mx-auto max-w-7xl p-4 sm:p-6">
    <div className="mb-4"><h1 className="text-xl font-semibold">새 모델 포즈 작업실</h1><p className="mt-1 text-sm text-[var(--muted)]">캔버스의 조작 안내와 간편 설정에서 관절 편집 방법을 확인하세요. AI 생성과 기존 프리셋 연동은 아직 지원하지 않습니다.</p></div>
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="relative h-[55vh] min-h-[360px] overflow-hidden rounded-lg bg-[var(--canvas-surround)] lg:h-[70vh]">
        <Canvas shadows camera={{ position: [0, 1.5, 7], fov: 42 }} onPointerMissed={() => setLockedJoint(null)}>
          <color attach="background" args={[CANVAS_SURROUND]} /><ambientLight intensity={1.2} /><directionalLight position={[3, 5, 4]} intensity={2} castShadow />
          <Grid args={[12, 12]} cellSize={0.25} sectionSize={1} fadeDistance={20} />
          <Suspense fallback={null}>{poses.map((pose, index) => <UltimateRigFigure key={index} pose={pose} index={index} figureScale={scales[index] ?? 1} isDragging={dragging} showPoints={showPoints} ikDragging={ikDragging} limitJoints={limitJoints} selectedJoint={lockedJoint?.figure === index ? lockedJoint.joint : null} hasLockedJoint={!!lockedJoint} x={(index - (poses.length - 1) / 2) * 1.6 + (offsets[index] ?? 0)} onSelect={(figure, selectedJoint) => { setSelected(figure); setJoint(selectedJoint); setLockedJoint({ figure, joint: selectedJoint }); }} onHoverJoint={(figure, hoveredJoint) => setLockedJoint((locked) => locked && (locked.figure !== figure || locked.joint !== hoveredJoint) ? null : locked)} onRotate={rotateJoint} onDragging={setDragging} onTargetDrag={targetDrag} onHint={setHint} />)}</Suspense>
          <OrbitControls makeDefault enabled={!dragging} target={[0, 0.9, 0]} />
        </Canvas>
        <RigCanvasHelp showPoints={showPoints} ikDragging={ikDragging} limitJoints={limitJoints} onShowPointsChange={setShowPoints} onIkDraggingChange={setIkDragging} onLimitJointsChange={(enabled) => { setLimitJoints(enabled); setMessage(enabled ? "관절 제한이 켜졌습니다. 기존 포즈는 유지하며 다음 관절 조작부터 제한합니다." : "관절 제한이 해제되었습니다. 과도한 회전은 모델 변형을 일으킬 수 있습니다."); }} />
        {hint && !dragging && <div className="pointer-events-none absolute bottom-4 left-1/2 z-10 max-w-[90%] -translate-x-1/2 rounded-full bg-[var(--foreground)]/90 px-3 py-2 text-center text-xs text-[var(--on-dark)]" role="status">{hint}</div>}
      </div>
      <section className="space-y-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 text-sm text-[var(--foreground)]">
        <label className="block">인물 수<select className="mt-1 w-full rounded-lg border border-[var(--border)] p-2" value={poses.length} onChange={(event) => void setFigureCount(Number(event.target.value))}><option value={1}>1명</option><option value={2}>2명</option></select></label>
        <label className="block">선택 인물<select className="mt-1 w-full rounded-lg border border-[var(--border)] p-2" value={selected} onChange={(event) => setSelected(Number(event.target.value))}>{poses.map((_, index) => <option key={index} value={index}>{index + 1}번 인물</option>)}</select></label>
        {poses.length > 1 && <label className="block">인물 좌우 위치: {(offsets[selected] ?? 0).toFixed(1)}<input className="mt-2 block w-full" type="range" min="-2" max="2" step="0.05" value={offsets[selected] ?? 0} onChange={(event) => setOffsets((current) => current.map((value, index) => index === selected ? Number(event.target.value) : value))} /></label>}
        <label className="block">키 배율: {(scales[selected] ?? 1).toFixed(2)}배<input className="mt-2 block w-full" type="range" min="0.5" max="2" step="0.05" value={scales[selected] ?? 1} onChange={(event) => setFigureScale(Number(event.target.value))} /></label>
        <label className="block">앉는 깊이: {Math.round((depths[selected] ?? 0) * 100)}%<input className="mt-2 block w-full" type="range" min="0" max="1" step="0.01" value={depths[selected] ?? 0} onChange={(event) => setSquat(Number(event.target.value))} /></label>
        <label className="block">관절<select className="mt-1 w-full rounded-lg border border-[var(--border)] p-2" value={joint} onChange={(event) => setJoint(event.target.value as UltimateJointId)}>{ids.map((id) => <option key={id} value={id}>{ULTIMATE_JOINTS[id].label}</option>)}</select></label>
        {(["X", "Y", "Z"] as const).map((axis, index) => { const [min, max] = ULTIMATE_JOINT_LIMITS[joint][index]; const degrees = Math.round(rotation[index] * 180 / Math.PI); return <label key={axis} className="block">{axis}: {degrees}° {limitJoints && min === max && <span className="text-[var(--muted)]">(잠김)</span>}<input className="mt-2 block w-full" type="range" min={limitJoints ? Math.min(min, degrees) : Math.min(-360, degrees)} max={limitJoints ? Math.max(max, degrees) : Math.max(360, degrees)} disabled={limitJoints && min === max} value={degrees} onChange={(event) => setAxis(index, Number(event.target.value))} /></label>; })}
        <div className="flex flex-wrap gap-2"><Button  onClick={save}>브라우저에 저장</Button><Button variant="outline"  onClick={load}>불러오기</Button><Button variant="outline"  onClick={() => { setPoses((current) => current.map((pose, index) => index === selected ? createUltimateRigPose() : pose)); setDepths((current) => current.map((depth, index) => index === selected ? 0 : depth)); }}>선택 인물 초기화</Button></div>
        <p role="status" className="text-xs leading-relaxed text-[var(--muted)]">{message}</p><p className="text-xs leading-relaxed text-[var(--muted)]">접지는 모델 표면 꼭짓점의 높이를 기준으로 한 보정이며 실제 물리 중력은 아닙니다. 인물 간 충돌과 접촉은 아직 자동 처리되지 않습니다.</p>
      </section>
    </div>
    {confirmDialog}
  </main>;
}
