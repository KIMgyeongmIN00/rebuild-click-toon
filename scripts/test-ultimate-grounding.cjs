/* eslint-disable @typescript-eslint/no-require-imports -- Node regression test for the studio's Three.js frame code. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const THREE = require("three");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 } }).outputText, filename);
const { lowestVertexY, rootForHips, groundedRootY } = require("../lib/pose/ultimate-rig-grounding.ts");

test("repeated pose changes keep a skinned mesh on the floor without accumulating root displacement", () => {
  // Execute the actual grounding branch to catch regressions in matrix update order.
  const source = fs.readFileSync("components/pose-editor/ultimate-rig-studio.tsx", "utf8");
  const branch = source.match(/if \(groundDirty\.current\) \{([\s\S]*?)groundDirty\.current = false;\s*\}/);
  assert.ok(branch, "studio grounding branch must be present");
  const ground = new Function("body", "scene", "THREE", "groundRootOffset", "lowestVertexY", branch[1]);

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
    ground(body, scene, THREE, ([lowest]) => -lowest, lowestVertexY);
    root.updateMatrixWorld(true); // renderer updates the skinned mesh between changes
    const floorPoint = mesh.localToWorld(mesh.getVertexPosition(0, new THREE.Vector3()));
    assert.ok(Math.abs(floorPoint.y) < 1e-6, `foot drifted to ${floorPoint.y}`);
    if (poseHeight === 0) offsets.push(body.position.y);
  }
  for (const offset of offsets) {
    assert.ok(Math.abs(offset - offsets[0]) < 1e-6, `root offset drifted from ${offsets[0]} to ${offset}`);
  }
});

test("hips drag: the root follows the hips, then its height is the solved pose's lowest point", () => {
  assert.deepEqual(rootForHips([0.5, 0, -1], [0.5, 0.9, -1], [0.7, 1.1, -0.8]).map((v) => +v.toFixed(9)), [0.7, 0.2, -0.8]);
  // Lifted 0.2: a jump. Pushed into the floor: the body stays on it. A figure placed lower keeps its floor.
  assert.equal(groundedRootY(0.2), 0.2);
  assert.equal(groundedRootY(-0.3), 0);
  assert.equal(groundedRootY(-0.3, -0.1), -0.1);
  assert.throws(() => groundedRootY(NaN), RangeError);
  assert.throws(() => rootForHips([0, 0, 0], [0, NaN, 0], [0, 0, 0]), RangeError);
});

test("lowestVertexY reads every visible mesh in world space", () => {
  const group = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  box.position.y = 2;
  const hidden = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  hidden.position.y = -5;
  hidden.visible = false;
  group.add(box, hidden);
  group.scale.setScalar(0.5);
  group.updateMatrixWorld(true);
  assert.ok(Math.abs(lowestVertexY(group) - 0.75) < 1e-9);
});
