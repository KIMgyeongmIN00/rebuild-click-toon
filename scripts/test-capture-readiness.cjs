/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
const THREE = require("three");

require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
};
const { captureSceneReady } = require("../components/pose-editor/capture-readiness.ts");

test("capture waits for a visible model, not editor-only or invisible meshes", () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  const editor = new THREE.Group();
  editor.userData.captureHide = true;
  editor.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  root.add(editor);
  scene.add(root);
  const figures = [{ id: "one", ultimateRigPose: {} }];
  const roots = new Map([["one", root]]);
  const rigs = new Map([["one", "ultimate"]]);
  const ready = () => captureSceneReady(figures, figures, scene, roots, rigs);
  assert.equal(ready(), false);
  const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 }));
  root.add(body);
  assert.equal(ready(), false);
  body.material.opacity = 1;
  assert.equal(ready(), true);
  root.visible = false;
  assert.equal(ready(), false);
  root.visible = true;
  body.material.visible = false;
  assert.equal(ready(), false);
});

test("capture rejects stale figures, detached roots, and rig changes using the same ID", () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  scene.add(root);
  const figures = [{ id: "one", ultimateRigPose: {} }];
  const roots = new Map([["one", root]]);
  const rigs = new Map([["one", "ultimate"]]);
  assert.equal(captureSceneReady(figures, figures, scene, roots, rigs), true);
  assert.equal(captureSceneReady([...figures], figures, scene, roots, rigs), false);
  rigs.set("one", "legacy");
  assert.equal(captureSceneReady(figures, figures, scene, roots, rigs), false);
  rigs.set("one", "ultimate");
  scene.remove(root);
  assert.equal(captureSceneReady(figures, figures, scene, roots, rigs), false);
});
