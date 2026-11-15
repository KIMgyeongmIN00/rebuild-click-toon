/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
const THREE = require("three");

require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, filename);
const { REFERENCE_POSE_CALCULATION_GUIDE } = require("../lib/pose/reference-pose-guide.ts");
const raw = fs.readFileSync("public/models/ultimate-bony.glb");
const gltf = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)).toString());
const node = (name) => {
  const result = gltf.nodes.find((item) => item.name === name);
  assert.ok(result, `missing ${name}`);
  return result;
};
const direction = (child, rotation) => new THREE.Vector3(...node(child).translation).applyEuler(new THREE.Euler(...rotation, "XYZ"));

test("rig-local isolated limb direction examples agree with actual GLB offsets", () => {
  for (const [side, sign] of [["Left", 1], ["Right", -1]]) {
    for (const name of [`${side}UpperArm`, `${side}LowerArm`, `${side}UpperLeg`, `${side}LowerLeg`]) {
      assert.deepEqual(node(name).rotation ?? [0, 0, 0, 1], [0, 0, 0, 1]);
    }
    assert.ok(direction(`${side}LowerArm`, [0, 0, sign * Math.PI / 2]).y > 0);
    assert.ok(direction(`${side}LowerArm`, [0, 0, -sign * Math.PI / 2]).y < 0);
    assert.ok(direction(`${side}Hand`, [0, -sign * Math.PI / 2, 0]).z > 0);
    assert.ok(direction(`${side}LowerLeg`, [-Math.PI / 2, 0, 0]).z > 0);
    assert.ok(direction(`${side}Foot`, [Math.PI / 2, 0, 0]).z < 0);
  }
});

test("guide explicitly preserves local units, occlusion and camera uncertainty", () => {
  for (const phrase of ["RADIANS", "XYZ", "inverse(R_parent_world)", "Omit genuinely ambiguous", "overhead", "provisional editor constraints"]) {
    assert.ok(REFERENCE_POSE_CALCULATION_GUIDE.includes(phrase), phrase);
  }
});
