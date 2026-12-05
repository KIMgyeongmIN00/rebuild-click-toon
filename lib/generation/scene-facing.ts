// Server only. Deterministic geometry for the pre-generation analysis (QA-02):
// which way each figure's body and head face relative to the capture camera,
// and whether the camera looks up or down. Units: world units (figure height
// about 1.7), angles in degrees.
import { Quaternion, Vector3 } from "three";
import type { Figure, PoseState } from "@/types/pose";
import { worldQuaternion } from "@/lib/pose/ultimate-rig-semantic-pose";
import type { Facing } from "@/lib/providers/scene-analysis";


export type FacingHint = {
  facing: Facing;
  /**
   * Horizontal angle between the facing direction and the direction to the
   * camera, -180..180. 0 faces the camera, ±180 faces away; positive turns
   * toward the image's right. Null when the direction is mostly vertical.
   */
  yawDegrees: number | null;
  /** "rig": computed from the figure's joints; "yaw-only": the figure's turn only (no rig joints). */
  source: "rig" | "yaw-only";
};

export type FigureGeometry = { body: FacingHint; head: FacingHint };
export type CameraAngle = "high" | "eye_level" | "low";

const DEG = 180 / Math.PI;
const UP = new Vector3(0, 1, 0);
// The figure frame is [left, up, forward]; the rig's rest pose faces +Z.
const FORWARD = new Vector3(0, 0, 1);
// Heights above the figure's feet, in figure heights, where the chest and head sit.
const CHEST_HEIGHT = 0.75;
const HEAD_HEIGHT = 0.92;
const FIGURE_HEIGHT = 1.7;
// Below this horizontal share the direction points mostly up or down (lying, bent over).
const MIN_HORIZONTAL = 0.35;

/** Bins a signed yaw (0 = facing the camera) into a facing label. */
export function facingFromYaw(yawDegrees: number): Facing {
  const a = Math.abs(yawDegrees);
  const side = yawDegrees >= 0 ? "right" : "left";
  if (a < 30) return "front";
  if (a < 67.5) return `front_3q_to_image_${side}`;
  if (a < 112.5) return `profile_to_image_${side}`;
  if (a < 150) return `back_3q_to_image_${side}`;
  return "back";
}

/** True when two labels disagree on front versus back (profile and unclear agree with anything). */
export function facingConflicts(a: Facing, b: Facing): boolean {
  const half = (f: Facing) => (f === "front" || f.startsWith("front_") ? "front" : f === "back" || f.startsWith("back_") ? "back" : null);
  const x = half(a);
  const y = half(b);
  return x !== null && y !== null && x !== y;
}

function hint(forward: Vector3, at: Vector3, camera: PoseState["camera"], source: FacingHint["source"]): FacingHint {
  const f = new Vector3(forward.x, 0, forward.z);
  if (f.length() < MIN_HORIZONTAL) return { facing: "unclear", yawDegrees: null, source };
  f.normalize();
  const toCamera = new Vector3(...camera.position).sub(at).setY(0);
  const view = new Vector3(...camera.target).sub(new Vector3(...camera.position));
  // Camera right on the ground plane; straight-down cameras fall back to +X.
  const right = view.clone().cross(UP).setY(0);
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  right.normalize();
  if (toCamera.lengthSq() < 1e-8) toCamera.copy(view).negate().setY(0);
  if (toCamera.lengthSq() < 1e-8) return { facing: "unclear", yawDegrees: null, source };
  toCamera.normalize();
  const cos = Math.max(-1, Math.min(1, f.dot(toCamera)));
  const magnitude = Math.acos(cos) * DEG;
  const yaw = Math.round((f.dot(right) >= 0 ? 1 : -1) * magnitude);
  return { facing: facingFromYaw(yaw), yawDegrees: yaw, source };
}

/** Body (chest) and head facing of one figure, seen from the capture camera. */
export function figureGeometry(figure: Figure, camera: PoseState["camera"]): FigureGeometry {
  const turn = new Quaternion().setFromAxisAngle(UP, figure.rotationY);
  const joints = figure.ultimateRigPose?.joints;
  const source: FacingHint["source"] = joints ? "rig" : "yaw-only";
  const direction = (id: "chest" | "head") =>
    FORWARD.clone().applyQuaternion(joints ? worldQuaternion(joints, id) : new Quaternion()).applyQuaternion(turn);
  const point = (height: number) => new Vector3(...figure.position).add(new Vector3(0, height * FIGURE_HEIGHT * figure.scale, 0));
  return {
    body: hint(direction("chest"), point(CHEST_HEIGHT), camera, source),
    head: hint(direction("head"), point(HEAD_HEIGHT), camera, source),
  };
}

/** Whether the camera looks down on (high) or up at (low) its target; 15° either way is eye level. */
export function cameraAngle(camera: PoseState["camera"]): { angle: CameraAngle; pitchDegrees: number } {
  const view = new Vector3(...camera.target).sub(new Vector3(...camera.position));
  const pitch = view.lengthSq() < 1e-8 ? 0 : Math.asin(Math.max(-1, Math.min(1, view.normalize().y))) * DEG;
  const pitchDegrees = Math.round(pitch);
  return { angle: pitch < -15 ? "high" : pitch > 15 ? "low" : "eye_level", pitchDegrees };
}
