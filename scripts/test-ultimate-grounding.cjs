/* eslint-disable @typescript-eslint/no-require-imports -- Node regression test for the studio's Three.js frame code. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const THREE = require("three");

test("repeated pose changes keep a skinned mesh on the floor without accumulating root displacement", () => {
  // Execute the actual grounding branch to catch regressions in matrix update order.
  const source = fs.readFileSync("components/pose-editor/ultimate-rig-studio.tsx", "utf8");
  const branch = source.match(/if \(groundDirty\.current\) \{([\s\S]*?)groundDirty\.current = false;\s*\}/);
  assert.ok(branch, "studio grounding branch must be present");
  const ground = new Function("body", "scene", "THREE", "groundRootOffset", branch[1]);

  const root = new THREE.Group();
  const body = new THREE.Group();
  const scene = new THREE.Group();
  root.add(body);
  body.add(scene);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0.2, 0], 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  const bone = new THREE.Bone();
  mesh.add(bone);
  scene.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([bone]));

  const offsets = [];
  for (const poseHeight of [0, -0.4, 0, -0.4, 0, -0.4, 0]) {
    bone.position.y = poseHeight;
    ground(body, scene, THREE, ([lowest]) => -lowest);
    root.updateMatrixWorld(true); // renderer updates the skinned mesh between changes
    const floorPoint = mesh.localToWorld(mesh.getVertexPosition(0, new THREE.Vector3()));
    assert.ok(Math.abs(floorPoint.y) < 1e-6, `foot drifted to ${floorPoint.y}`);
    if (poseHeight === 0) offsets.push(body.position.y);
  }
  for (const offset of offsets) {
    assert.ok(Math.abs(offset - offsets[0]) < 1e-6, `root offset drifted from ${offsets[0]} to ${offset}`);
  }
});
