/* eslint-disable @typescript-eslint/no-require-imports */
// Start an isolated, locally configured production server first.
// PERF_EXPECT_OPTIMIZED=0 is reserved for comparison with the eager-loading baseline.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { launchOptions } = require('./browser-launch.cjs');

const origin = process.env.TEST_BASE_URL || 'http://localhost:1059';
const url = new URL(origin);
if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
  throw new Error('TEST_BASE_URL must be an isolated loopback HTTP server');
}
const fixtureId = '11111111-2222-4333-8444-555555555555';
const storageKey = 'clicktoon:pose:ultimate:last:v2';

async function main() {
  const browser = await chromium.launch(launchOptions({ args: ['--enable-unsafe-swiftshader', '--proxy-server=http://127.0.0.1:9', '--disable-background-networking'] }));
  try {
    const context = await browser.newContext({ locale: "ko-KR", viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    await context.addInitScript(() => { localStorage.setItem('clicktoon:photo-intro-seen:guest', '1'); localStorage.setItem("clicktoon:workshop-guide-seen", "1"); });
    await context.route('**/*', route => {
      const requestUrl = new URL(route.request().url());
      return requestUrl.origin === url.origin ? route.continue() : route.abort();
    });
    const initial = await context.newPage();
    const requests = [];
    initial.on('request', request => { if (request.url().endsWith('.glb')) requests.push(new URL(request.url()).pathname); });
    await initial.goto(`${origin}/workshop`, { waitUntil: 'load' });
    await initial.getByText('장면 구성 · 1/2').waitFor();
    await initial.waitForFunction(key => localStorage.getItem(key), storageKey);
    await initial.waitForFunction(() => performance.getEntriesByType('resource').some(entry => entry.name.endsWith('/models/ultimate-bony.glb')), null, { timeout: 30000 });
    await initial.waitForTimeout(3000); // catches a late eager preload, not application readiness
    const original = await initial.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
    assert.ok(requests.includes('/models/ultimate-bony.glb'), 'default scene requests ultimate model');
    assert.equal(requests.includes('/models/bony.glb'), process.env.PERF_EXPECT_OPTIMIZED === '0', 'legacy model request matches tested build');
    await context.close();

    for (const mode of ['legacy', 'mixed']) {
      const scene = structuredClone(original);
      const legacy = structuredClone(scene.figures[0]);
      legacy.id = 'legacy-fixture';
      delete legacy.ultimateRigPose;
      scene.figures = mode === 'legacy' ? [legacy] : [legacy, { ...structuredClone(scene.figures[0]), id: 'ultimate-fixture' }];
      const ctx = await browser.newContext({ locale: "ko-KR", viewport: { width: 1440, height: 900 }, acceptDownloads: true });
      await ctx.addInitScript(() => { localStorage.setItem('clicktoon:photo-intro-seen:guest', '1'); localStorage.setItem("clicktoon:workshop-guide-seen", "1"); });
      await ctx.route('**/*', route => {
        const requestUrl = new URL(route.request().url());
        if (requestUrl.origin !== url.origin) return route.abort();
        if (requestUrl.pathname === `/api/feed/${fixtureId}`) return route.fulfill({ json: { item: { kind: 'result', figures: scene.figures, camera: scene.camera, settings: { aspect: scene.aspect }, extraPrompt: null } } });
        return route.continue();
      });
      const page = await ctx.newPage();
      const legacyResponse = page.waitForResponse(response => response.url().endsWith('/models/bony.glb') && response.ok(), { timeout: 30000 });
      await page.goto(`${origin}/workshop?from=${fixtureId}`, { waitUntil: 'load' });
      await legacyResponse;
      await page.waitForFunction(({ key, count }) => {
        try { const pose = JSON.parse(localStorage.getItem(key)); return pose.figures.length === count && pose.figures[0].id === 'legacy-fixture' && !pose.figures[0].ultimateRigPose; } catch { return false; }
      }, { key: storageKey, count: scene.figures.length });
      await page.getByRole('tab', { name: '세부조정', exact: true }).click();
      const legacyRadio = page.getByRole('radio', { name: /피규어 1/ });
      assert.equal(await legacyRadio.getAttribute('aria-checked'), 'true');
      await page.locator('canvas').first().waitFor({ state: 'visible' });
      await page.getByRole('tab', { name: '자세', exact: true }).click();
      // The GLB response can finish before the first rendered frame. Retry only
      // after the app explicitly reports that the scene is not ready yet.
      const pending = page.getByText('3D 장면을 불러오는 중이에요. 잠시 후 다시 시도해 주세요.');
      const downloadPromise = page.waitForEvent('download', { timeout: 60000 });
      let download;
      for (let attempt = 0; attempt < 3 && !download; attempt++) {
        await page.getByRole('button', { name: '캔버스 캡처' }).click();
        download = await Promise.race([downloadPromise, pending.waitFor().then(() => null)]);
        if (!download) await pending.waitFor({ state: 'hidden' });
      }
      assert.ok(download, mode + ' scene did not become ready');
      assert.match(download.suggestedFilename(), /\.png$/);
      await page.getByRole('tab', { name: '세부조정', exact: true }).click();
      await page.getByRole('button', { name: '선택 인물을 새 모델로 전환' }).click();
      await page.waitForFunction(key => {
        try { return !!JSON.parse(localStorage.getItem(key)).figures[0].ultimateRigPose; } catch { return false; }
      }, storageKey);
      await ctx.close();
    }
    // Reproduce a public legacy import after the default scene is already ready.
    // Hold the model response to check whether capture remains usable during suspension.
    if (process.env.PERF_EXPECT_OPTIMIZED !== '0') {
    const slow = await browser.newContext({ locale: "ko-KR", viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    await slow.addInitScript(() => { localStorage.setItem('clicktoon:photo-intro-seen:guest', '1'); localStorage.setItem("clicktoon:workshop-guide-seen", "1"); });
    const legacy = structuredClone(original.figures[0]);
    legacy.id = 'legacy-fixture';
    delete legacy.ultimateRigPose;
    let releaseFeed;
    let releaseModel;
    let seenModel;
    const feedGate = new Promise(resolve => { releaseFeed = resolve; });
    const modelGate = new Promise(resolve => { releaseModel = resolve; });
    const modelSeen = new Promise(resolve => { seenModel = resolve; });
    await slow.route('**/*', async route => {
      const requestUrl = new URL(route.request().url());
      if (requestUrl.origin !== url.origin) return route.abort();
      if (requestUrl.pathname === `/api/feed/${fixtureId}`) {
        await feedGate;
        return route.fulfill({ json: { item: { kind: 'result', figures: [legacy], camera: original.camera, settings: { aspect: original.aspect } } } });
      }
      if (requestUrl.pathname === '/models/bony.glb') {
        seenModel();
        await modelGate;
      }
      return route.continue();
    });
    const page = await slow.newPage();
    await page.goto(`${origin}/workshop?from=${fixtureId}`, { waitUntil: 'domcontentloaded' });
    await page.locator('canvas').first().waitFor({ state: 'visible' });
    await page.waitForFunction(() => performance.getEntriesByType('resource').some(entry => entry.name.endsWith('/models/ultimate-bony.glb')));
    releaseFeed();
    await Promise.race([modelSeen, new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error('Legacy model not requested')), 30000);
      timer.unref();
    })]);
    await page.getByRole('tab', { name: '자세', exact: true }).click();
    const capture = page.getByRole('button', { name: '캔버스 캡처' });
    const artifacts = path.resolve('artifacts/performance/rig-loading-capture');
    fs.mkdirSync(artifacts, { recursive: true });
    let downloadedDuringLoad = false;
    page.on('download', () => { downloadedDuringLoad = true; });
    await capture.click();
    await page.getByText('3D 장면을 불러오는 중이에요. 잠시 후 다시 시도해 주세요.').waitFor();
    assert.equal(downloadedDuringLoad, false, 'pending model must not produce a canvas download');
    await page.getByRole('tab', { name: '세부조정', exact: true }).click();
    await page.getByRole('tab', { name: '카메라', exact: true }).click();
    await page.getByRole('button', { name: '볼록', exact: true }).click();
    await page.getByText('미리보기 생성 중…').waitFor();
    assert.equal(await page.getByAltText('왜곡 미리보기').count(), 0, 'pending model must not produce a distortion preview');
    const modelResponse = page.waitForResponse(response => response.url().endsWith('/models/bony.glb') && response.ok());
    releaseModel();
    await modelResponse;
    await page.waitForFunction(key => {
      try { return JSON.parse(localStorage.getItem(key)).figures[0].id === 'legacy-fixture'; } catch { return false; }
    }, storageKey);
    await page.getByAltText('왜곡 미리보기').waitFor({ timeout: 30000 });
    await page.getByRole('tab', { name: '자세', exact: true }).click();
    const loadedDownload = page.waitForEvent('download');
    await capture.click();
    const loadedPath = path.join(artifacts, `loaded-protected-${Date.now()}.png`);
    await (await loadedDownload).saveAs(loadedPath);
    assert.ok(fs.statSync(loadedPath).size > 0, 'capture resumes once the model loads');
    await slow.close();
    }
    console.log('Default model request and legacy/mixed feed render, selection, capture and conversion passed.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
