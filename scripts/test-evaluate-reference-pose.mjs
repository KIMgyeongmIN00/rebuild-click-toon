import test from "node:test";
import assert from "node:assert/strict";
import { evaluate, rotationErrorDegrees } from "./evaluate-reference-pose.mjs";

const pose = (joints = {}) => ({ rigVersion: "ultimate-bony/v1", rotationSpace: "bone-local-xyz-radians", joints });
const camera = { position: [0, 1, 3], target: [0, 1, 0], fov: 50 };
const sample = { id: "a", poseId: "pose1", split: "eval", image: "a.png", pose: pose({ elbow_l: [0, 0, 0] }), camera, visibility: { elbow_l: "visible", knee_l: "occluded" } };
const manifest = { schema: "clicktoon.synthetic-pose-dataset/v1", records: [sample] };

test("quaternion error respects equivalent Euler rotations and wraparound", () => {
  assert.ok(rotationErrorDegrees([0, 0, 0], [0, 0, 2 * Math.PI]) < 1e-5);
  assert.ok(Math.abs(rotationErrorDegrees([0, 0, 0], [Math.PI / 2, 0, 0]) - 90) < 1e-8);
});

test("reports abstentions, visibility and comparable camera metrics", () => {
  const report = evaluate(manifest, { records: [{ id: "a", pose: pose({ elbow_l: [Math.PI / 2, 0, 0], knee_l: [0, 0, 0] }), camera }] });
  assert.equal(report.coverage.visible.predicted, 1);
  assert.equal(report.coverage.occluded.predicted, 1);
  assert.equal(report.coverage.unknown.total, 52);
  assert.equal(report.jointAngularErrorDegrees.samples, 2);
  assert.ok(Math.abs(report.jointAngularErrorDegrees.mean - 45) < 1e-8);
  assert.equal(report.camera.meanDirectionErrorDegrees, 0);
  assert.equal(report.camera.meanPositionDistance, 0);
});

test("rejects leakage, duplicates, unknown joints, and reports missing results", () => {
  assert.throws(() => evaluate({ ...manifest, records: [sample, { ...sample, id: "b", split: "train" }] }, { records: [] }), /leakage/);
  assert.throws(() => evaluate(manifest, { records: [{ id: "a" }, { id: "a" }] }), /duplicate/);
  const invalid = evaluate(manifest, { records: [{ id: "a", pose: pose({ bogus: [0, 0, 0] }) }] });
  assert.equal(invalid.invalidPredictions.length, 1);
  assert.equal(invalid.jointAngularErrorDegrees.mean, null);
  assert.deepEqual(evaluate(manifest, { records: [] }).missingPredictionIds, ["a"]);
});
