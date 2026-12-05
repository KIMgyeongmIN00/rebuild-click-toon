import type { PoseState } from "@/types/pose";

type Vec3 = [number, number, number];
/** Orbit camera at capture time: world units and a vertical fov in degrees. */
export type CaptureCamera = { position: Vec3; target: Vec3; fov: number };

// Same bounds as the camera in types/pose.ts. A value outside them would make
// the server's parsePoseState drop the whole scene, so it is never sent.
const FOV_MIN = 10;
const FOV_MAX = 120;

const finiteVec = (value: unknown): value is Vec3 =>
  Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === "number" && Number.isFinite(n));

/** The camera if every value is one the pose schema accepts, else null. */
export function validCaptureCamera(camera: CaptureCamera | null | undefined): CaptureCamera | null {
  if (!camera || !finiteVec(camera.position) || !finiteVec(camera.target)) return null;
  if (!Number.isFinite(camera.fov) || camera.fov < FOV_MIN || camera.fov > FOV_MAX) return null;
  return { position: [...camera.position], target: [...camera.target], fov: camera.fov };
}

/**
 * The scene sent with a generation request. OrbitControls never writes the
 * view back to pose.camera, so the camera read with the capture replaces it;
 * the stored input then holds the view the PNG was rendered from. Without a
 * usable capture camera the scene's own camera stays.
 */
export function generationPose(pose: PoseState, captured: CaptureCamera | null | undefined): PoseState {
  const camera = validCaptureCamera(captured);
  return {
    ...pose,
    ...(camera ? { camera } : {}),
    // The capture tints mannequins by figure when there are several.
    mannequinColors: pose.figures.length > 1,
  };
}

/** Normalized screen point [x, y] (0..1 inside the output frame). */
export type ScreenPoint = [number, number];

/** Midpoint of two screen points, or the one that exists. */
export function midpoint(a: ScreenPoint | null, b: ScreenPoint | null): ScreenPoint | null {
  if (a && b) return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return a ?? b;
}

/**
 * The foot lower on screen (larger y). Whether the feet are in the frame is
 * decided by the one closer to the bottom edge, so a midpoint would call a
 * pose full-body while one foot is cut off.
 */
export function lowerPoint(a: ScreenPoint | null, b: ScreenPoint | null): ScreenPoint | null {
  if (a && b) return a[1] >= b[1] ? a : b;
  return a ?? b;
}
