import type { Figure } from "../../types/pose";
import type { ReferenceCamera } from "./reference-camera";
import { poseTopHeight } from "./pose-silhouette";

/** Same shape as the workroom's saved camera (components/pose-editor/scene.tsx CameraState). */
export type PhotoCameraState = { position: [number, number, number]; target: [number, number, number]; fov: number };

const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Where to put the orbit camera so it sees the figures built from a photo
 * (buildPhotoFigures) the way the photo did: the photo's height angle and
 * framing (full body, upper body, portrait), fitting every figure. The
 * photo's left-right angle is already in the figures' yaw, so the camera
 * stays in front (+z). The frame is centered on the poses' real height so a
 * crouched figure is not pushed to the bottom. `aspect` is width / height of
 * the frame that must hold the figures.
 */
export function photoCameraState(estimate: ReferenceCamera, figures: Figure[], aspect: number, fov: number): PhotoCameraState | null {
  if (!figures.length || !(fov > 0)) return null;
  const elevation = estimate.elevationDegrees * Math.PI / 180;
  const xs = figures.map((figure) => figure.position[0]);
  const spread = Math.max(...xs) - Math.min(...xs);
  const tops = figures.map((figure) => figure.position[1] + (figure.ultimateRigPose ? poseTopHeight(figure.ultimateRigPose) : 1.7) * figure.scale);
  const bottom = Math.min(...figures.map((figure) => figure.position[1]));
  const height = Math.max(0.3, Math.max(...tops) - bottom);
  const standing = 1.7 * Math.max(...figures.map((figure) => figure.scale));
  // Cropped framings look at the upper body of a standing height.
  const center = estimate.framing === "portrait" ? bottom + standing * 0.86 : estimate.framing === "upper_body" ? bottom + standing * 0.7 : bottom + height / 2;
  const frameHeight = estimate.framing === "portrait" ? standing * 0.32 : estimate.framing === "upper_body" ? standing * 0.65 : height * 1.2;
  const width = (estimate.framing === "full_body" ? Math.max(height, standing * 0.6) : standing * 0.8) + spread;
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const distance = Math.max(frameHeight, width / safeAspect) / (2 * Math.tan((fov * Math.PI / 180) / 2)) * 1.15;
  const target: [number, number, number] = [
    xs.reduce((sum, x) => sum + x, 0) / figures.length,
    center,
    figures.reduce((sum, figure) => sum + figure.position[2], 0) / figures.length,
  ];
  const position: [number, number, number] = [
    target[0],
    target[1] + Math.sin(elevation) * distance,
    target[2] + Math.cos(elevation) * distance,
  ];
  return { position: position.map(round) as PhotoCameraState["position"], target: target.map(round) as PhotoCameraState["target"], fov };
}
