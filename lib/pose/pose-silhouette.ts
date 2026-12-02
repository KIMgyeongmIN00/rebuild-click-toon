import { Vector3 } from "three";
import type { UltimateRigPose } from "./ultimate-rig";
import { LIMB_CONTROLS } from "./ultimate-rig-data-map";
import { worldQuaternion } from "./ultimate-rig-semantic-pose";

/** A 2D stick figure: line segments and a head circle, y down, height about 1. */
export type Silhouette = { lines: [number, number, number, number][]; head: { x: number; y: number; r: number } };
export type SilhouetteFigure = { pose: UltimateRigPose; position?: [number, number, number]; rotationY?: number };

// Proportions of a 1-unit-tall figure.
const PELVIS = 0.52, SPINE = 0.3, NECK = 0.06, HEAD = 0.075, SHOULDER = 0.11, HIP = 0.06;
const UPPER_ARM = 0.17, FOREARM = 0.15, THIGH = 0.245, SHIN = 0.245;
/** The rig is 1.7 scene units tall. */
const SCENE_UNIT = 1 / 1.7;

/**
 * Projects rig poses to a small drawing for preset cards. The rig's own
 * forward kinematics gives each bone's direction; bone lengths are fixed
 * proportions, so this is an icon, not a measurement. The view is turned
 * 30 degrees so limbs reaching toward the viewer still show.
 */
export function poseSilhouette(figures: SilhouetteFigure[], viewDegrees = -30): Silhouette[] {
  const view = viewDegrees * Math.PI / 180;
  return figures.map(({ pose, position = [0, 0, 0], rotationY = 0 }) => {
    const joints = pose.joints;
    const yaw = (v: Vector3) => new Vector3(v.x * Math.cos(rotationY) + v.z * Math.sin(rotationY), v.y, -v.x * Math.sin(rotationY) + v.z * Math.cos(rotationY));
    const place = (v: Vector3) => yaw(v).add(new Vector3(position[0] * SCENE_UNIT, position[1] * SCENE_UNIT, position[2] * SCENE_UNIT));
    // Screen right for a camera at `view` around the figure: [cos, 0, -sin] in [left, up, forward].
    // Rounded so server and browser render identical attributes (their Math
    // functions may differ in the last digits, which breaks hydration).
    const round = (value: number) => Math.round(value * 1e4) / 1e4 || 0;
    const project = (v: Vector3): [number, number] => [round(v.x * Math.cos(view) - v.z * Math.sin(view)), round(-v.y)];
    const axis = (id: Parameters<typeof worldQuaternion>[1], x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(worldQuaternion(joints, id));
    const limb = (id: keyof typeof LIMB_CONTROLS) => new Vector3(...LIMB_CONTROLS[id].rest).applyQuaternion(worldQuaternion(joints, id)).normalize();

    const pelvis = new Vector3(0, PELVIS, 0).applyQuaternion(worldQuaternion(joints, "root"));
    const neck = pelvis.clone().addScaledVector(axis("chest", 0, 1, 0), SPINE);
    const headCenter = neck.clone().addScaledVector(axis("head", 0, 1, 0), NECK + HEAD);
    const lines: Silhouette["lines"] = [];
    const segment = (a: Vector3, b: Vector3) => { const [x1, y1] = project(place(a)); const [x2, y2] = project(place(b)); lines.push([x1, y1, x2, y2]); };
    segment(pelvis, neck);
    for (const side of ["l", "r"] as const) {
      const sign = side === "l" ? 1 : -1;
      const shoulder = neck.clone().addScaledVector(axis("chest", sign, 0, 0), SHOULDER);
      const elbow = shoulder.clone().addScaledVector(limb(`shoulder_${side}`), UPPER_ARM);
      const wrist = elbow.clone().addScaledVector(limb(`elbow_${side}`), FOREARM);
      segment(neck, shoulder); segment(shoulder, elbow); segment(elbow, wrist);
      const hip = pelvis.clone().addScaledVector(axis("root", sign, 0, 0), HIP);
      const knee = hip.clone().addScaledVector(limb(`hip_${side}`), THIGH);
      const ankle = knee.clone().addScaledVector(limb(`knee_${side}`), SHIN);
      segment(pelvis, hip); segment(hip, knee); segment(knee, ankle);
    }
    const [hx, hy] = project(place(headCenter));
    return { lines, head: { x: hx, y: hy, r: HEAD } };
  });
}

/** A viewBox that fits every silhouette with a margin. */
export function silhouetteViewBox(silhouettes: Silhouette[], margin = 0.08): string {
  const xs: number[] = [], ys: number[] = [];
  for (const { lines, head } of silhouettes) {
    for (const [x1, y1, x2, y2] of lines) { xs.push(x1, x2); ys.push(y1, y2); }
    xs.push(head.x - head.r, head.x + head.r); ys.push(head.y - head.r, head.y + head.r);
  }
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const size = Math.max(maxX - minX, maxY - minY) + margin * 2;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  return `${(cx - size / 2).toFixed(3)} ${(cy - size / 2).toFixed(3)} ${size.toFixed(3)} ${size.toFixed(3)}`;
}

/** Space between the head and a name badge above it, in scene units. */
export const BADGE_GAP = 0.3;

/**
 * Approximate top of the head above the ground for a grounded pose, in scene
 * units before figure scale. The rig puts its lowest point on the ground, so
 * this is the pose's own height: about 1.7 standing, much less crouched.
 */
export function poseTopHeight(pose: UltimateRigPose): number {
  const [figure] = poseSilhouette([{ pose }], 0);
  const ys = figure.lines.flatMap(([, y1, , y2]) => [y1, y2]).concat(figure.head.y - figure.head.r, figure.head.y + figure.head.r);
  return (Math.max(...ys) - Math.min(...ys)) / SCENE_UNIT;
}

/**
 * Head center above the neck along the head's axis, for a 1-unit-tall
 * figure. Measured on the ultimate-bony mannequin, whose head mesh spans
 * about 0.81..1.0 of its height with the center near 0.905; the silhouette's
 * NECK + HEAD (0.135) draws the icon's head higher than that.
 */
const HEAD_CENTER = 0.085;
/** Top of the mannequin's head above the neck, same measure. */
const HEAD_TOP = 0.18;

export type PoseAnchorName = "headTop" | "head" | "pelvis" | "feet";

/**
 * Top of the head, head center, pelvis and feet (midway between the ankles)
 * of a grounded pose, in scene units before figure scale, in the figure frame ([left, up, forward] = three.js x, y, z for an
 * unturned figure) with the pose's lowest point on y = 0, as the rig places
 * it. Same fixed proportions as poseSilhouette, so an approximation.
 */
export function poseAnchors(pose: UltimateRigPose): Record<PoseAnchorName, [number, number, number]> {
  const [figure] = poseSilhouette([{ pose }], 0);
  // Silhouette y points down, so its largest y is the lowest point.
  const lowest = -Math.max(...figure.lines.flatMap(([, y1, , y2]) => [y1, y2]), figure.head.y + figure.head.r);
  const joints = pose.joints;
  const pelvis = new Vector3(0, PELVIS, 0).applyQuaternion(worldQuaternion(joints, "root"));
  const neck = pelvis.clone().addScaledVector(new Vector3(0, 1, 0).applyQuaternion(worldQuaternion(joints, "chest")), SPINE);
  const headAxis = new Vector3(0, 1, 0).applyQuaternion(worldQuaternion(joints, "head"));
  const head = neck.clone().addScaledVector(headAxis, HEAD_CENTER);
  const headTop = neck.clone().addScaledVector(headAxis, HEAD_TOP);
  const limb = (id: keyof typeof LIMB_CONTROLS) => new Vector3(...LIMB_CONTROLS[id].rest).applyQuaternion(worldQuaternion(joints, id)).normalize();
  const feet = new Vector3();
  for (const side of ["l", "r"] as const) {
    const hip = pelvis.clone().addScaledVector(new Vector3(side === "l" ? 1 : -1, 0, 0).applyQuaternion(worldQuaternion(joints, "root")), HIP);
    feet.addScaledVector(hip.addScaledVector(limb(`hip_${side}`), THIGH).addScaledVector(limb(`knee_${side}`), SHIN), 0.5);
  }
  const scene = (v: Vector3): [number, number, number] => [v.x / SCENE_UNIT, (v.y - lowest) / SCENE_UNIT, v.z / SCENE_UNIT];
  return { headTop: scene(headTop), head: scene(head), pelvis: scene(pelvis), feet: scene(feet) };
}
