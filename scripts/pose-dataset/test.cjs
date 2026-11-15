/* eslint-disable @typescript-eslint/no-require-imports -- This test runs directly under Node's CommonJS loader. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, existsSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');

test('renders isolated pose-grouped samples with complete provenance', { timeout: 120000 }, () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'clicktoon-dataset-test-'));
  const output = path.join(parent, 'data');
  const script = path.join(__dirname, 'generate.cjs');
  execFileSync(process.execPath, [script, output], { stdio: 'pipe' });
  const manifest = JSON.parse(readFileSync(path.join(output, 'manifest.json'), 'utf8'));
  assert.equal(manifest.schema, 'clicktoon.synthetic-pose-dataset/v1');
  assert.match(manifest.rigAsset.sha256, /^[a-f0-9]{64}$/);
  assert.equal(manifest.records.length, 32);
  const groups = new Map();
  for (const record of manifest.records) {
    assert.ok(['train', 'eval'].includes(record.split));
    assert.ok(!groups.has(record.poseId) || groups.get(record.poseId) === record.split);
    groups.set(record.poseId, record.split);
    assert.equal(record.pose.rigVersion, 'ultimate-bony/v1');
    assert.equal(record.pose.rotationSpace, 'bone-local-xyz-radians');
    assert.ok(record.camera.position.every(Number.isFinite));
    assert.equal(record.visibility, 'unknown');
    assert.equal(record.modelTransform.grounding, 'rest-bounds-only');
    assert.ok(existsSync(path.join(output, record.image)));
    assert.equal(readFileSync(path.join(output, record.image)).subarray(1, 4).toString(), 'PNG');
  }
  assert.throws(() => execFileSync(process.execPath, [script, output], { stdio: 'pipe' }), /Command failed/);
});
