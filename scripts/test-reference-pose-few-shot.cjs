/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
const THREE = require("three");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, filename);
test("GLB upper-arm rest offsets confirm the documented isolated shoulder Z signs", () => {
  const raw = fs.readFileSync("public/models/ultimate-bony.glb");
  const gltf = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)).toString());
  for (const [side, liftSign] of [["Left", 1], ["Right", -1]]) {
    const arm = gltf.nodes.find((node) => node.name === `${side}UpperArm`);
    const forearm = gltf.nodes.find((node) => node.name === `${side}LowerArm`);
    assert.equal(arm.rotation, undefined, "arm rest rotation must be identity");
    const offset = new THREE.Vector3(...forearm.translation);
    assert.ok(offset.x * liftSign > 0);
    const raised = offset.clone().applyEuler(new THREE.Euler(0, 0, liftSign * Math.PI / 2, "XYZ"));
    const lowered = offset.clone().applyEuler(new THREE.Euler(0, 0, -liftSign * Math.PI / 2, "XYZ"));
    assert.ok(raised.y > 1, `${side} +lift rotation must point upward`);
    assert.ok(lowered.y < -1, `${side} -lift rotation must point downward`);
  }
});
