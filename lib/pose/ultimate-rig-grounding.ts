import { Mesh, Vector3, type Object3D } from "three";

/**
 * Grounding for the Ultimate rig (analysis 4.3). A figure's `position[1]` is the height of its
 * lowest mesh point: after every pose change the body is shifted so that point sits there
 * (`UltimateRigFigure`). Dragging the hips inverts this: the whole figure moves so the hips
 * follow the pointer, pinned limbs are solved, then the root height is read back from the
 * solved pose's lowest point. No new flag turns grounding off.
 */

/** World Y of the lowest vertex of every visible mesh under `scene` (skinned meshes skinned on the CPU). */
export function lowestVertexY(scene: Object3D): number {
  let lowest = Infinity;
  const vertex = new Vector3();
  scene.traverse((object) => {
    if (!(object instanceof Mesh) || !object.visible) return;
    const positions = object.geometry.getAttribute("position");
    if (!positions) return;
    for (let i = 0; i < positions.count; i++) {
      object.getVertexPosition(i, vertex);
      object.localToWorld(vertex);
      if (vertex.y < lowest) lowest = vertex.y;
    }
  });
  return lowest;
}

type Vec = readonly [number, number, number];

/** The figure's root position that puts its hips at `target`, keeping everything else where it is relative to the hips. */
export function rootForHips(root: Vec, hips: Vec, target: Vec): [number, number, number] {
  if (![...root, ...hips, ...target].every(Number.isFinite)) throw new RangeError("Invalid hips placement");
  return [root[0] + target[0] - hips[0], root[1] + target[1] - hips[1], root[2] + target[2] - hips[2]];
}

/**
 * The root height after a hips drag: the solved pose's lowest point (world Y), so the body stays
 * where the drag put it, but never below `floor` (the body never sinks into the ground; a figure
 * already placed lower keeps its own height as the floor).
 */
export function groundedRootY(lowestY: number, floor = 0): number {
  if (!Number.isFinite(lowestY) || !Number.isFinite(floor)) throw new RangeError("Invalid grounding input");
  return Math.max(floor, lowestY);
}
