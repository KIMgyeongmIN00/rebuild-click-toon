#!/usr/bin/env node
// Offline evaluation: node scripts/evaluate-reference-pose.mjs manifest.json predictions.json
// Predictions: {"records":[{"id":"...","pose":{rigVersion,rotationSpace,joints},
// "camera": <world-space camera OR /api/reference-pose camera estimate>}]}.
// This compares absolute local XYZ rotations, not visual similarity or FK positions.
// Missing ground-truth rotations are rest/identity per the rig contract; missing
// predicted rotations are abstentions, never silently scored as zero error.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Euler, Quaternion, Vector3 } from "three";
import { ULTIMATE_JOINTS, parseUltimateRigPose } from "../lib/pose/ultimate-rig.ts";
import { referenceCameraSchema } from "../lib/pose/reference-camera.ts";

const ids = Object.keys(ULTIMATE_JOINTS);
const mean = (values) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
const vector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const cameraValid = (c) => isObject(c) && vector(c.position) && vector(c.target) && Number.isFinite(c.fov) && c.fov > 0 && c.fov < 180 && new Vector3(...c.position).distanceTo(new Vector3(...c.target)) > 1e-9;
const angularDifference = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
const degrees = (radians) => radians * 180 / Math.PI;

// Same camera-to-target convention used by the editor. At the pole azimuth is
// undefined, so it is intentionally excluded rather than given a fake value.
function measuredAngles(camera) {
  const offset = new Vector3(...camera.position).sub(new Vector3(...camera.target));
  const horizontal = Math.hypot(offset.x, offset.z);
  return {
    azimuth: horizontal / offset.length() < 1e-6 ? null : degrees(Math.atan2(offset.x, offset.z)),
    elevation: degrees(Math.atan2(offset.y, horizontal)),
  };
}

export function rotationErrorDegrees(a, b) {
  const qa = new Quaternion().setFromEuler(new Euler(...a, "XYZ"));
  const qb = new Quaternion().setFromEuler(new Euler(...b, "XYZ"));
  return qa.angleTo(qb) * 180 / Math.PI;
}

function validateRecords(data, label) {
  if (!isObject(data) || !Array.isArray(data.records)) throw new Error(`${label}: records array required`);
  const seen = new Set();
  for (const record of data.records) {
    if (!isObject(record) || typeof record.id !== "string" || !record.id || seen.has(record.id)) throw new Error(`${label}: missing or duplicate id`);
    seen.add(record.id);
  }
}

export function evaluate(manifest, predictions) {
  validateRecords(manifest, "manifest");
  validateRecords(predictions, "predictions");
  if (manifest.schema !== "clicktoon.synthetic-pose-dataset/v1") throw new Error("Unsupported manifest schema");
  const groups = new Map();
  for (const r of manifest.records) {
    if (typeof r.poseId !== "string" || !r.poseId || !["train", "eval"].includes(r.split)) throw new Error(`${r.id}: poseId and train/eval split required`);
    if (!r.image || typeof r.image !== "string") throw new Error(`${r.id}: image path required`);
    parseUltimateRigPose(r.pose);
    if (!cameraValid(r.camera)) throw new Error(`${r.id}: invalid ground truth camera`);
    if (groups.has(r.poseId) && groups.get(r.poseId) !== r.split) throw new Error(`train/eval pose leakage: ${r.poseId}`);
    groups.set(r.poseId, r.split);
  }
  const known = new Set(manifest.records.map((r) => r.id));
  for (const r of predictions.records) if (!known.has(r.id)) throw new Error(`prediction id not in manifest: ${r.id}`);
  const byId = new Map(predictions.records.map((r) => [r.id, r]));
  const angles = [], cameraPosition = [], cameraDirection = [], cameraFov = [], cameraAzimuth = [], cameraElevation = [];
  const coverage = Object.fromEntries(["visible", "occluded", "unknown"].map((k) => [k, { total: 0, predicted: 0 }]));
  const invalid = [], missing = [];
  const evalRecords = manifest.records.filter((r) => r.split === "eval");
  for (const r of evalRecords) {
    const prediction = byId.get(r.id);
    let pose, camera;
    if (!prediction) missing.push(r.id);
    else {
      try {
        pose = parseUltimateRigPose(prediction.pose);
        if (prediction.camera != null) {
          if (cameraValid(prediction.camera)) camera = prediction.camera;
          else camera = referenceCameraSchema.parse(prediction.camera);
        }
      } catch (err) { invalid.push({ id: r.id, error: String(err.message) }); pose = null; }
    }
    for (const id of ids) {
      const value = isObject(r.visibility) ? r.visibility[id] : r.visibility;
      const visibility = ["visible", "occluded"].includes(value) ? value : "unknown";
      coverage[visibility].total++;
      if (!pose || !(id in pose.joints)) continue;
      coverage[visibility].predicted++;
      angles.push(rotationErrorDegrees(r.pose.joints[id] ?? [0, 0, 0], pose.joints[id]));
    }
    if (pose && camera && cameraValid(camera)) {
      const p = new Vector3(...camera.position), t = new Vector3(...camera.target);
      const gp = new Vector3(...r.camera.position), gt = new Vector3(...r.camera.target);
      cameraPosition.push(p.distanceTo(gp));
      cameraDirection.push(p.clone().sub(t).angleTo(gp.clone().sub(gt)) * 180 / Math.PI);
      cameraFov.push(Math.abs(camera.fov - r.camera.fov));
    } else if (pose && camera) {
      const measured = measuredAngles(r.camera);
      if (measured.azimuth !== null) cameraAzimuth.push(angularDifference(camera.azimuthDegrees, measured.azimuth));
      cameraElevation.push(Math.abs(camera.elevationDegrees - measured.elevation));
    }
  }
  return { evalRecords: evalRecords.length, predictionsProvided: evalRecords.length - missing.length, missingPredictionIds: missing, invalidPredictions: invalid, jointAngularErrorDegrees: { mean: mean(angles), samples: angles.length }, coverage, camera: { compared: cameraPosition.length, meanPositionDistance: mean(cameraPosition), meanDirectionErrorDegrees: mean(cameraDirection), meanFovErrorDegrees: mean(cameraFov), estimatedAngles: { elevationSamples: cameraElevation.length, meanElevationErrorDegrees: mean(cameraElevation), azimuthSamples: cameraAzimuth.length, meanAzimuthErrorDegrees: mean(cameraAzimuth) } }, caveats: ["Only eval split is scored; missing predictions and unreported joints are abstentions.", "Angular errors describe local rotations, not screen-space accuracy; visibility is unknown unless explicitly annotated.", "World-space camera metrics require compatible coordinates. API camera angles assume an unrotated subject and use target-relative direction; framing, distance and field of view cannot be inferred from its response. Azimuth is omitted at the vertical pole."] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 4) throw new Error("Usage: node scripts/evaluate-reference-pose.mjs <manifest.json> <predictions.json>");
    const data = process.argv.slice(2).map((p) => JSON.parse(readFileSync(p, "utf8")));
    const result = evaluate(...data);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result.invalidPredictions.length || result.missingPredictionIds.length || !result.evalRecords) process.exitCode = 1;
  } catch (err) { process.stderr.write(`${err.message}\n`); process.exitCode = 1; }
}
