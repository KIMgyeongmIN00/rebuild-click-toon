import { DUO_PRESETS, type DuoGroup } from "./duo-presets";
import { createUltimateRigPose, type UltimateJointId, type UltimateRigPose } from "../../lib/pose/ultimate-rig";
import { clampUltimateRotation } from "../../lib/pose/ultimate-rig-limits";

type Degrees = Partial<Record<UltimateJointId, [number, number, number]>>;
type Placement = { position: [number, number, number]; rotationY: number; pose: UltimateRigPose };
export type UltimateDuoPreset = { id: string; label: string; group: DuoGroup; hint: string; left: Placement; right: Placement };
const rad = (degrees: number) => degrees * Math.PI / 180;

// Authored for the Ultimate Bony T-pose and bone-local axes, not copied from
// the legacy rig. These are starting compositions, not guaranteed contacts.
function pose(joints: Degrees): UltimateRigPose {
  return { ...createUltimateRigPose(), joints: Object.fromEntries(Object.entries(joints).map(([id, value]) => [id, clampUltimateRotation(id as UltimateJointId, value!.map(rad) as [number, number, number])])) };
}
const armsDown: Degrees = { shoulder_l: [0, 0, -75], shoulder_r: [0, 0, 75], elbow_l: [0, -12, 0], elbow_r: [0, 12, 0] };
const left = (y: number, z: number, bend = 0): Degrees => ({ shoulder_l: [0, -y, -z], elbow_l: [0, -bend, 0] });
const right = (y: number, z: number, bend = 0): Degrees => ({ shoulder_r: [0, y, z], elbow_r: [0, bend, 0] });
const figure = (x: number, yaw: number, joints: Degrees, z = 0): Placement => ({ position: [x, 0, z], rotationY: rad(yaw), pose: pose({ ...armsDown, ...joints }) });
function preset(id: string, a: Placement, b: Placement): UltimateDuoPreset {
  const metadata = DUO_PRESETS.find((item) => item.id === id);
  if (!metadata) throw new Error(`Missing duo preset metadata: ${id}`);
  return { id, label: metadata.label, group: metadata.group, hint: metadata.hint, left: a, right: b };
}

export const ULTIMATE_DUO_PRESETS: UltimateDuoPreset[] = [
  preset("talk", figure(-0.52, 68, { ...left(35, 48, 55), head: [0, 10, 0] }), figure(0.52, -68, { ...right(30, 55, 50), head: [0, -10, 0] })),
  preset("listen", figure(-0.55, 72, { ...left(45, 40, 65), ...right(35, 48, 60) }), figure(0.55, -66, { ...left(65, 30, 95), ...right(65, 30, 95), head: [8, -8, 0] })),
  preset("handshake", figure(-0.42, 82, right(70, 35, 35)), figure(0.42, -82, right(70, 35, 35))),
  preset("high_five", figure(-0.46, 78, right(25, -65, 20)), figure(0.46, -78, right(25, -65, 20))),
  preset("hug", figure(-0.35, 84, { ...left(60, 22, 75), ...right(60, 22, 75) }), figure(0.35, -84, { ...left(60, 22, 75), ...right(60, 22, 75) })),
  preset("shoulder_arm", figure(-0.4, 0, right(10, 0, 35)), figure(0.4, 0, { head: [0, -8, -8] })),
  preset("hold_hands", figure(-0.4, 0, right(10, 35, 15)), figure(0.4, 0, left(10, 35, 15))),
  preset("back_to_back", figure(-0.3, -90, {}), figure(0.3, 90, {})),
  preset("standoff", figure(-0.55, 85, { ...left(45, 40, 70), ...right(40, 42, 70), hip_l: [-20, 0, 0], knee_l: [25, 0, 0] }), figure(0.55, -85, { ...left(40, 42, 70), ...right(45, 40, 70), hip_r: [-20, 0, 0], knee_r: [25, 0, 0] })),
  preset("attack_block", figure(-0.55, 85, { ...right(65, -35, 30), ...left(30, 55, 30), hip_l: [-35, 0, 0], knee_l: [45, 0, 0] }), figure(0.55, -85, { ...left(45, -10, 90), ...right(45, -10, 90), hip_r: [-25, 0, 0], knee_r: [35, 0, 0] })),
  preset("clash", figure(-0.48, 80, { ...left(35, -65, 45), ...right(35, -65, 45), hip_l: [-30, 0, 0], knee_l: [40, 0, 0] }), figure(0.48, -80, { ...left(35, -65, 45), ...right(35, -65, 45), hip_r: [-30, 0, 0], knee_r: [40, 0, 0] })),
  preset("kneel_look_up", figure(-0.48, 76, { ...left(35, 48, 55), hip_l: [-85, 0, 0], knee_l: [100, 0, 0], hip_r: [-20, 0, 0], knee_r: [110, 0, 0], head: [-15, 0, 0] }), figure(0.48, -76, { head: [15, 0, 0] })),
  preset("point_react", figure(-0.6, 70, { ...right(85, 10, 5) }), figure(0.6, -70, { ...left(40, 30, 75), ...right(40, 30, 75), head: [-12, 0, 0] })),
  preset("walk_together", figure(-0.4, -5, { ...left(-15, 70, 20), ...right(20, 70, 20), hip_l: [-25, 0, 0], knee_l: [15, 0, 0], hip_r: [20, 0, 0], knee_r: [30, 0, 0] }), figure(0.4, 5, { ...left(20, 70, 20), ...right(-15, 70, 20), hip_r: [-25, 0, 0], knee_r: [15, 0, 0], hip_l: [20, 0, 0], knee_l: [30, 0, 0] })),
  preset("dance", figure(-0.4, 80, { ...right(30, -55, 25), ...left(45, 50, 80) }), figure(0.4, -80, { ...left(30, -55, 25), ...right(45, 50, 80) })),
];
