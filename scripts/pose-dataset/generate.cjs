#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loader transpiles the app's extensionless TypeScript imports. */
// Local-only synthetic benchmark renderer. Never reads user uploads or secrets.
const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync, mkdirSync, existsSync } = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const ts = require('typescript');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../..');
require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, filename);
};
const { ULTIMATE_JOINTS, ultimateRigPoseSchema } = require('../../lib/pose/ultimate-rig.ts');
const { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } = require('../../lib/pose/ultimate-rig-presets.ts');

const selected = [
  ['base', 'train'], ['relaxed', 'train'], ['walk', 'train'], ['wave', 'train'],
  ['squat', 'train'], ['cheer', 'eval'], ['run', 'eval'], ['think', 'eval'],
];
const views = [
  { id: 'front', position: [0, 1.2, 4], target: [0, 0.9, 0], fov: 42 },
  { id: 'side', position: [4, 1.2, 0], target: [0, 0.9, 0], fov: 42 },
  { id: 'top', position: [0, 4, 0.01], target: [0, 0.9, 0], fov: 42 },
  { id: 'portrait', position: [0, 1.6, 1.4], target: [0, 1.5, 0], fov: 32 },
];
const html = `<!doctype html><html><head><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script></head><body style="margin:0"><script type="module">
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
const renderer = new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true}); renderer.setSize(512,512); renderer.setPixelRatio(1); renderer.setClearColor(0xf4f0eb); document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight(0xffffff,0x777788,2)); const light = new THREE.DirectionalLight(0xffffff,2); light.position.set(3,5,6); scene.add(light);
const gltf = await new GLTFLoader().loadAsync('/model.glb'); gltf.scene.updateMatrixWorld(true); const bounds = new THREE.Box3().setFromObject(gltf.scene); const size = bounds.getSize(new THREE.Vector3()); const center = bounds.getCenter(new THREE.Vector3()); const scale = 1.7 / size.y; const model = new THREE.Group(); model.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale); model.scale.setScalar(scale); model.add(gltf.scene); scene.add(model);
window.renderPose = ({pose,camera,nodes}) => { for (const [id,node] of Object.entries(nodes)) { const bone=gltf.scene.getObjectByName(node); if(!bone) throw new Error('Missing bone '+node); bone.rotation.set(...(pose.joints[id] || [0,0,0]),'XYZ'); } const c = new THREE.PerspectiveCamera(camera.fov,1,0.001,100); c.position.fromArray(camera.position); c.lookAt(...camera.target); c.updateProjectionMatrix(); renderer.render(scene,c); return {position:model.position.toArray(),scale:model.scale.toArray(),grounding:'rest-bounds-only'}; };
window.ready = true;
</script></body></html>`;

async function main() {
  const output = path.resolve(process.argv[2] || path.join(root, 'artifacts/pose-dataset'));
  const manifestPath = path.join(output, 'manifest.json');
  if (existsSync(output)) throw new Error(`Refusing to overwrite existing directory: ${output}. Choose a new output directory.`);
  mkdirSync(path.join(output, 'images'), { recursive: true });
  const asset = path.join(root, 'public/models/ultimate-bony.glb');
  const assetHash = createHash('sha256').update(readFileSync(asset)).digest('hex');
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost').pathname;
    if (url === '/') { res.setHeader('content-type', 'text/html'); return res.end(html); }
    let file;
    if (url === '/model.glb') file = asset;
    else if (url.startsWith('/three/')) {
      const base = path.join(root, 'node_modules/three');
      file = path.resolve(base, '.' + url.slice('/three'.length));
      if (!file.startsWith(base + path.sep)) { res.statusCode = 403; return res.end(); }
    } else { res.statusCode = 404; return res.end(); }
    try { res.setHeader('content-type', file.endsWith('.js') ? 'text/javascript' : 'model/gltf-binary'); res.end(readFileSync(file)); }
    catch { res.statusCode = 404; res.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    const localChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    const executablePath = process.env.POSE_DATASET_CHROMIUM || (existsSync(localChrome) ? localChrome : undefined);
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
    const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
    page.on('pageerror', error => console.error(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.ready === true, null, { timeout: 30000 });
    const records = [];
    const nodes = Object.fromEntries(Object.entries(ULTIMATE_JOINTS).map(([id, value]) => [id, value.node]));
    for (const [presetId, split] of selected) {
      const preset = ULTIMATE_RIG_PRESETS.find(item => item.id === presetId);
      if (!preset) throw new Error(`Unknown preset: ${presetId}`);
      const pose = ultimateRigPoseSchema.parse(ultimatePoseForPreset(preset));
      for (const view of views) {
        const { id: viewId, ...camera } = view;
        const id = `${presetId}-${viewId}`;
        const modelTransform = await page.evaluate(input => window.renderPose(input), { pose, camera, nodes });
        const image = `images/${id}.png`;
        await page.locator('canvas').screenshot({ path: path.join(output, image), animations: 'disabled' });
        records.push({ id, poseId: presetId, split, image, pose, camera, modelTransform, visibility: 'unknown', provenance: { kind: 'synthetic', presetId, generator: 'scripts/pose-dataset/generate.cjs' } });
      }
    }
    const manifest = { schema: 'clicktoon.synthetic-pose-dataset/v1', rigAsset: { path: 'public/models/ultimate-bony.glb', sha256: assetHash }, records };
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
    console.log(`Rendered ${records.length} samples to ${manifestPath}`);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
