import { Quaternion, Vector3, type Object3D } from "three";
import { ULTIMATE_JOINTS, type UltimateJointId } from "./ultimate-rig";
import type { UltimateEffector } from "./ultimate-rig-ik";
import { limbChain, solveLimbIkAnalytic, type Euler3 } from "./ultimate-rig-limb-ik";

/**
 * 손·발 고정 (개발 전달 v1.1 §5, stage 8). A pin keeps a hand or foot where it was pinned while
 * other joints change: editing anything outside the limb re-solves the limb (IK) to its pin;
 * editing the limb itself (its shoulder/hip, elbow/knee, wrist/ankle) or dragging its point moves
 * the pin. Pins act in IK only.
 *
 * Editor state only: never in `ultimateRigPose`, the saved scene, the URL or a generation request
 * (the undo history keeps them with the pose). Stored in the figure root's frame (the group
 * carrying `figure.position`, `rotationY` and `scale`), so moving the whole figure carries its pins
 * along; a hips drag keeps them fixed in the world and re-stores them in the new frame.
 */
export type LimbPin = { position: [number, number, number]; quaternion: [number, number, number, number] };
export type FigurePins = Partial<Record<UltimateEffector, LimbPin>>;
/** Pins by figure id. A figure keeps its pins while another figure is selected; they act when it is shown again. */
export type PinMap = Readonly<Record<string, FigurePins>>;
export const NO_PINS: PinMap = Object.freeze({});

export const LIMB_LABEL: Record<UltimateEffector, string> = { wrist_l: "왼손", wrist_r: "오른손", ankle_l: "왼발", ankle_r: "오른발" };

const bone = (root: Object3D, id: UltimateJointId) => root.getObjectByName(ULTIMATE_JOINTS[id].node) ?? null;

/** The pin for where `effector` is now, in `root`'s frame. Null when the bone is missing. */
export function capturePin(root: Object3D, effector: UltimateEffector): LimbPin | null {
  const end = bone(root, effector);
  if (!end) return null;
  root.updateWorldMatrix(true, true);
  const position = root.worldToLocal(end.getWorldPosition(new Vector3()));
  const quaternion = root.getWorldQuaternion(new Quaternion()).invert().multiply(end.getWorldQuaternion(new Quaternion()));
  return { position: position.toArray() as LimbPin["position"], quaternion: quaternion.toArray() as LimbPin["quaternion"] };
}

/** A pin in world space for `root`'s current placement. */
export function pinWorld(root: Object3D, pin: LimbPin): { position: Vector3; quaternion: Quaternion } {
  root.updateWorldMatrix(true, false);
  return {
    position: root.localToWorld(new Vector3(...pin.position)),
    quaternion: root.getWorldQuaternion(new Quaternion()).multiply(new Quaternion(...pin.quaternion)),
  };
}

/** A world-space pin back in `root`'s frame (after the root moved). */
export function pinFromWorld(root: Object3D, world: { position: Vector3; quaternion: Quaternion }): LimbPin {
  root.updateWorldMatrix(true, false);
  return {
    position: root.worldToLocal(world.position.clone()).toArray() as LimbPin["position"],
    quaternion: root.getWorldQuaternion(new Quaternion()).invert().multiply(world.quaternion).toArray() as LimbPin["quaternion"],
  };
}

/** Within 1 mm (in the root's units) and about half a degree. */
export function samePin(a: LimbPin | undefined, b: LimbPin | undefined, tolerance = 0.001): boolean {
  if (!a || !b) return a === b;
  const distance = Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1], a.position[2] - b.position[2]);
  const dot = Math.abs(a.quaternion.reduce((sum, value, index) => sum + value * b.quaternion[index], 0));
  return distance <= tolerance && dot >= Math.cos(0.005);
}

/** How far the limb's end is from its pin: position (world units) and rotation (radians). */
export function pinOffset(root: Object3D, effector: UltimateEffector, pin: LimbPin): { distance: number; angle: number } {
  const end = bone(root, effector);
  if (!end) return { distance: 0, angle: 0 };
  root.updateWorldMatrix(true, true);
  const target = pinWorld(root, pin);
  return { distance: end.getWorldPosition(new Vector3()).distanceTo(target.position), angle: end.getWorldQuaternion(new Quaternion()).angleTo(target.quaternion) };
}

/** The limb's joint angles, rounded, to notice when something else changed them. */
export function chainKey(root: Object3D, effector: UltimateEffector): string {
  return limbChain(effector).map((id) => {
    const r = bone(root, id)?.rotation;
    return r ? `${r.x.toFixed(5)},${r.y.toFixed(5)},${r.z.toFixed(5)}` : "-";
  }).join("|");
}

/** How far (radians) a solved hand or foot may turn from its pin before it counts as not held. */
export const PIN_TURN_TOLERANCE = 0.002;

/**
 * Re-solves pinned limbs on `root` (mutating its bones) so each hand or foot is back on its pin,
 * position and rotation. `world` overrides a pin's target (a hips drag keeps pins in the world while
 * the root moves). Returns the changed joint angles, the limbs that could not reach (`missed`) and
 * the hands or feet that reached but could not keep the pin's rotation because a wrist or ankle
 * limit stopped them (`turned`: a foot tipped onto its toes, which the grounding then lifts).
 */
export function solvePins(root: Object3D, pins: FigurePins, options: { enforceLimits: boolean; world?: Partial<Record<UltimateEffector, { position: Vector3; quaternion: Quaternion }>> }) {
  const rotations: Partial<Record<UltimateJointId, Euler3>> = {};
  const missed: UltimateEffector[] = [];
  const turned: UltimateEffector[] = [];
  for (const [effector, pin] of Object.entries(pins) as [UltimateEffector, LimbPin][]) {
    const target = options.world?.[effector] ?? pinWorld(root, pin);
    const result = solveLimbIkAnalytic(root, effector, target.position, { enforceLimits: options.enforceLimits, endWorldQuaternion: target.quaternion });
    Object.assign(rotations, result.rotations);
    if (!result.reached) missed.push(effector);
    else if ((bone(root, effector)?.getWorldQuaternion(new Quaternion()).angleTo(target.quaternion) ?? 0) > PIN_TURN_TOLERANCE) turned.push(effector);
  }
  return { rotations, missed, turned };
}

/** The map without the given figures' pins (their pose was replaced: a preset, a saved scene, a photo). */
export function withoutPins(map: PinMap, figureIds: readonly string[]): PinMap {
  if (!figureIds.some((id) => map[id])) return map;
  const next = { ...map };
  for (const id of figureIds) delete next[id];
  return next;
}
