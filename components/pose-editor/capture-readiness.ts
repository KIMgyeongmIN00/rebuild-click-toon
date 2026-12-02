import type { Mesh, Object3D, Scene } from "three";
import type { Figure } from "@/types/pose";

type Rig = "legacy" | "ultimate";

/** Check the committed scene, including Suspense-hidden ancestors, at capture time. */
export function captureSceneReady(
  requested: Figure[], committed: Figure[], scene: Scene,
  roots: Map<string, Object3D>, rigs: Map<string, Rig>,
): boolean {
  // A React Three Fiber commit may lag behind the page that requested capture.
  if (requested !== committed || requested.length === 0 || roots.size !== requested.length) return false;
  return requested.every((figure) => {
    const root = roots.get(figure.id);
    if (!root || rigs.get(figure.id) !== (figure.ultimateRigPose ? "ultimate" : "legacy")) return false;
    let visibleMesh = false;
    root.traverse((object) => {
      if (visibleMesh || !(object as Mesh).isMesh) return;
      const materials = (object as Mesh).material;
      if (![materials].flat().some((material) => material.visible && (!material.transparent || material.opacity > 0))) return;
      let current: Object3D | null = object;
      while (current && current !== scene && current.visible && !current.userData.captureHide &&
        !(current as Object3D & { isTransformControlsRoot?: boolean }).isTransformControlsRoot &&
        !(current as Object3D & { isTransformControlsGizmo?: boolean }).isTransformControlsGizmo) current = current.parent;
      if (current === scene && scene.visible) visibleMesh = true;
    });
    return visibleMesh;
  });
}
