import { DEFAULT_POSE } from "../../types/pose";
import { validCaptureCamera, type CaptureCamera } from "./capture-snapshot";

/**
 * Opening a shared composition in the workroom (QA-03). The R3F <Canvas>
 * applies its camera prop only when it mounts and OrbitControls never writes
 * the view back to pose.camera, so a camera loaded later must go through the
 * live camera's restore(). These helpers decide which camera to apply.
 */

/**
 * The camera a public result opens with. Generations before QA-01 stored the
 * editor's untouched pose.camera, which is almost always DEFAULT_POSE.camera
 * whatever the user framed; such a value cannot be told apart from a real
 * default view, and both open the same way. Results without a usable camera
 * open with the default framing too, so the visitor's own view never leaks in.
 */
export function feedResultCamera(camera: unknown): CaptureCamera {
  return validCaptureCamera(camera as CaptureCamera | null) ?? structuredClone(DEFAULT_POSE.camera);
}

/**
 * The camera a saved whole scene opens with, or null to keep the current one.
 * Scene saves made before QA-03 carry no camera.
 */
export function savedSceneCamera(entry: { scope: string; camera?: CaptureCamera | null }): CaptureCamera | null {
  if (entry.scope !== "scene" || !entry.camera) return null;
  return structuredClone(entry.camera);
}

type Restorer = { restore: (camera: CaptureCamera) => void };

/**
 * Hands cameras to the live camera, holding the latest one until the canvas
 * registers its access (the 3D scene loads lazily, a fetch can finish first).
 */
export function cameraRestoreQueue<A extends Restorer>() {
  let access: A | null = null;
  let pending: CaptureCamera | null = null;
  return {
    register(next: A) {
      access = next;
      if (pending) { const camera = pending; pending = null; next.restore(camera); }
    },
    restore(camera: CaptureCamera) {
      if (access) access.restore(camera);
      else pending = camera;
    },
  };
}
