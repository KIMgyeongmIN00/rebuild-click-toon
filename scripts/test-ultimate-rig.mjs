import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import {
  createUltimateRigPose,
  parseUltimateRigPose,
  ULTIMATE_JOINTS,
  ULTIMATE_RIG_VERSION,
} from "../lib/pose/ultimate-rig.ts";
// The application uses extensionless TypeScript imports; compile the schema as
// CommonJS here, as in test-pose-rig-schema.cjs, so Node can resolve them.
const require = createRequire(import.meta.url);
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => {
  const source = readFileSync(filename, "utf8");
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
};
const { DEFAULT_POSE, parsePoseState } = require("../types/pose.ts");

test("explicit rig pose round-trips without sharing mutable joint data", () => {
  const pose = createUltimateRigPose();
  pose.joints.elbow_l = [0, -Math.PI / 2, 0];
  const parsed = parseUltimateRigPose(JSON.parse(JSON.stringify(pose)));
  assert.deepEqual(parsed, pose);
  assert.equal(parsed.rigVersion, ULTIMATE_RIG_VERSION);
  parsed.joints.elbow_l[1] = 0;
  assert.equal(pose.joints.elbow_l[1], -Math.PI / 2);
  assert.deepEqual(createUltimateRigPose().joints, {});
});

test("legacy and ambiguous data cannot be silently treated as ultimate poses", () => {
  assert.throws(() => parseUltimateRigPose(DEFAULT_POSE));
  assert.throws(() => parseUltimateRigPose({ joints: {} }));
  assert.throws(() => parseUltimateRigPose({ ...createUltimateRigPose(), rigVersion: "skinned-v3" }));
  assert.deepEqual(parsePoseState(DEFAULT_POSE), DEFAULT_POSE);
});

test("invalid joint IDs, rotation units and non-finite vectors are rejected", () => {
  const base = createUltimateRigPose();
  assert.throws(() => parseUltimateRigPose({ ...base, joints: { bogus: [0, 0, 0] } }));
  assert.throws(() => parseUltimateRigPose({ ...base, joints: { head: [0, Infinity, 0] } }));
  assert.throws(() => parseUltimateRigPose({ ...base, joints: { head: [0, 0] } }));
  assert.throws(() => parseUltimateRigPose({ ...base, rotationSpace: "world-degrees" }));
});

const asset = path.join(os.homedir(), "Downloads/Ultimate_Bony_rig/Ultimate_Bony_rig/Ultimate_Bony_rig.glb");
test("mapping points to unique GLB bone nodes with identity rest rotation", { skip: !existsSync(asset) }, () => {
  const buffer = readFileSync(asset);
  assert.equal(buffer.toString("ascii", 0, 4), "glTF");
  const json = JSON.parse(buffer.subarray(20, 20 + buffer.readUInt32LE(12)).toString());
  const jointIndices = new Set(json.skins.flatMap((skin) => skin.joints));
  const nodes = new Map(json.nodes.map((node, index) => [node.name, { node, index }]));
  const mapped = Object.values(ULTIMATE_JOINTS).map(({ node }) => node);
  assert.equal(new Set(mapped).size, mapped.length);
  for (const name of mapped) {
    const found = nodes.get(name);
    assert.ok(found, `missing joint ${name}`);
    assert.ok(jointIndices.has(found.index), `${name} is not a skin joint`);
    assert.deepEqual(found.node.rotation ?? [0, 0, 0, 1], [0, 0, 0, 1], `${name} rest rotation is not identity`);
  }
});
