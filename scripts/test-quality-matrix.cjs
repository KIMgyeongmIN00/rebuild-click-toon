/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const matrix = require("../docs/rebuild/ai-test-results/quality-matrix.json");

test("quality matrix covers stable single and two-figure scenarios", () => {
  assert.equal(matrix.version, 1);
  assert.equal(new Set(matrix.cases.map((item) => item.id)).size, matrix.cases.length);
  assert.ok(matrix.cases.some((item) => item.figures === 1));
  assert.ok(matrix.cases.some((item) => item.figures === 2));
  assert.ok(matrix.cases.every((item) => [1, 2].includes(item.figures)));
  assert.deepEqual(matrix.criteria, ["character_identity", "pose_accuracy", "limb_anatomy", "composition", "artifact_free"]);
});
