import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "./evaluate-reference-pose.mjs";

const pose = (joints = {}) => ({ rigVersion: "ultimate-bony/v1", rotationSpace: "bone-local-xyz-radians", joints });
const sample = (id, camera) => ({ id, poseId: id, split: "eval", image: `${id}.png`, pose: pose(), camera, visibility: "unknown" });
const worldCamera = (position) => ({ position, target: [0, 0, 0], fov: 42 });
const manifest = (...records) => ({ schema: "clicktoon.synthetic-pose-dataset/v1", records });
const estimate = (azimuthDegrees, elevationDegrees) => ({ framing: "portrait", azimuthDegrees, elevationDegrees, confidence: 0.8 });
const prediction = (id, camera) => ({ id, pose: pose({ elbow_l: [0, 0, 0] }), camera });

test("scores actual endpoint camera angles without inventing camera position or fov", () => {
  const report = evaluate(manifest(sample("front", worldCamera([0, 1, 1])), sample("back", worldCamera([0, 0, -1]))), {
    records: [prediction("front", estimate(0, 45)), prediction("back", estimate(-180, 0))],
  });
  assert.equal(report.jointAngularErrorDegrees.samples, 2);
  assert.equal(report.coverage.unknown.predicted, 2);
  assert.equal(report.camera.compared, 0);
  assert.equal(report.camera.meanPositionDistance, null);
  assert.equal(report.camera.estimatedAngles.meanElevationErrorDegrees, 0);
  assert.equal(report.camera.estimatedAngles.meanAzimuthErrorDegrees, 0);
});

test("azimuth wraps around, vertical camera skips undefined azimuth", () => {
  const radians = Math.PI / 180;
  const report = evaluate(manifest(sample("wrap", worldCamera([Math.sin(179 * radians), 0, Math.cos(179 * radians)])), sample("top", worldCamera([0, 2, 0]))), {
    records: [prediction("wrap", estimate(-179, 0)), prediction("top", estimate(45, 80))],
  });
  assert.equal(report.camera.estimatedAngles.azimuthSamples, 1);
  assert.ok(Math.abs(report.camera.estimatedAngles.meanAzimuthErrorDegrees - 2) < 1e-9);
  assert.equal(report.camera.estimatedAngles.elevationSamples, 2);
  assert.equal(report.camera.estimatedAngles.meanElevationErrorDegrees, 5);
});

test("rejects malformed endpoint cameras while retaining missing and leak reporting", () => {
  const record = sample("front", worldCamera([0, 0, 1]));
  const invalid = evaluate(manifest(record), { records: [prediction("front", { ...estimate(0, 0), confidence: 2 })] });
  assert.equal(invalid.invalidPredictions.length, 1);
  assert.equal(invalid.jointAngularErrorDegrees.samples, 0);
  assert.deepEqual(evaluate(manifest(record), { records: [] }).missingPredictionIds, ["front"]);
  assert.throws(() => evaluate(manifest(record, { ...record, id: "train", split: "train" }), { records: [] }), /leakage/);
});
