#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
// Anonymous local lab measurement. Canvas visibility is not proof of editor readiness.
const { chromium } = require('playwright');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const help = `Usage: node scripts/perf-home-workshop.cjs --chrome /absolute/path/to/chrome [--port 1059] [--runs 5] [--preset mobile|desktop] [--settle-ms 5000]
Starts no server. Use an anonymous isolated production server with dummy data and server-side external networking disabled.
Each run opens a fresh browser context, waits on home, then clicks the navigation link to the workshop.
Use --settle-ms 0 for immediate navigation or --settle-ms 5000 for a five-second prefetch window.
Results are written to artifacts/performance/; no URL query, request headers, or body is recorded.
Canvas visibility is a rendering milestone, not proof that a 3D model or interactions are ready.
Chrome proxy and browser route interception block non-local browser requests; server networking needs separate isolation.`;

function parse(argv) {
  if (argv.includes('--help')) { console.log(help); process.exit(0); }
  const opts = { port: '1059', runs: '5', preset: 'mobile', 'settle-ms': '5000' };
  for (let i = 0; i < argv.length; i += 2) {
    if (!['--chrome', '--port', '--runs', '--preset', '--settle-ms'].includes(argv[i]) || !argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('Invalid arguments. Use --help.');
    opts[argv[i].slice(2)] = argv[i + 1];
  }
  if (!opts.chrome || !path.isAbsolute(opts.chrome)) throw new Error('--chrome must be an absolute executable path.');
  for (const [key, min, max] of [['port', 1, 65535], ['runs', 1, 20], ['settle-ms', 0, 30000]]) {
    if (!/^\d+$/.test(opts[key]) || +opts[key] < min || +opts[key] > max) throw new Error(`Invalid ${key}.`);
  }
  if (!['mobile', 'desktop'].includes(opts.preset)) throw new Error('Invalid preset.');
  return opts;
}

async function main() {
  const opts = parse(process.argv.slice(2));
  const root = path.resolve(__dirname, '..');
  const origin = `http://127.0.0.1:${opts.port}`;
  const output = path.join(root, 'artifacts', 'performance', `home-workshop-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(output, { recursive: true });
  const viewport = opts.preset === 'mobile' ? { width: 412, height: 823 } : { width: 1440, height: 900 };
  const deviceScaleFactor = opts.preset === 'mobile' ? 1.75 : 1;
  const browser = await chromium.launch({ executablePath: opts.chrome, headless: true, args: ['--disable-background-networking', '--proxy-server=http://127.0.0.1:9'] });
  const metadata = { timestamp: new Date().toISOString(), origin, node: process.version, chromium: browser.version(), playwright: require('playwright/package.json').version, preset: opts.preset, viewport, deviceScaleFactor, runs: +opts.runs, homeWaitMs: +opts['settle-ms'], cache: 'fresh browser context per run; home prefetch allowed until click', limitation: 'No CPU/network throttling; canvas visible does not prove model or interaction readiness; browser-only isolation; local lab only.' };
  try { metadata.commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(); metadata.dirty = !!execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim(); } catch { metadata.commit = null; metadata.dirty = null; }
  const results = [];
  try {
    for (let run = 1; run <= +opts.runs; run++) {
      const context = await browser.newContext({ locale: "ko-KR", viewport, deviceScaleFactor, isMobile: opts.preset === 'mobile', hasTouch: opts.preset === 'mobile', serviceWorkers: 'block' });
      const page = await context.newPage();
      await page.addInitScript(() => performance.setResourceTimingBufferSize(2000));
      const blocked = [];
      await context.route('**/*', async route => {
        const u = new URL(route.request().url());
        if (u.origin === origin) return route.continue();
        blocked.push({ scheme: u.protocol, reason: 'non-local-origin' });
        return route.abort();
      });
      const result = { run, blockedRequests: blocked };
      try {
        await page.goto(origin, { waitUntil: 'load', timeout: 60000 });
        await page.waitForTimeout(+opts['settle-ms']);
        result.homeResources = await page.evaluate(() => performance.getEntriesByType('resource').map(e => ({ pathname: new URL(e.name).pathname, type: e.initiatorType, startMs: e.startTime, durationMs: e.duration, transferBytes: e.transferSize, encodedBodyBytes: e.encodedBodySize })));
        result.homeNavigation = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return n ? { durationMs: n.duration, transferBytes: n.transferSize, encodedBodyBytes: n.encodedBodySize } : null; });
        // App Router navigation preserves the document and its resource timeline.
        // Clear after the home snapshot so the second list contains only entries
        // completed after this point; in-flight requests can still span the cut.
        result.resourceCutMs = await page.evaluate(() => { performance.clearResourceTimings(); return performance.now(); });
        // Below 768px the links sit behind the hamburger button.
        if (opts.preset === 'mobile') await page.getByRole('button', { name: '메뉴 열기' }).click();
        const start = process.hrtime.bigint();
        await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '포즈 작업실' }).click();
        await page.waitForURL(url => url.origin === origin && url.pathname === '/workshop', { timeout: 60000 });
        result.clickToUrlMs = Number(process.hrtime.bigint() - start) / 1e6;
        await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 60000 });
        result.clickToCanvasVisibleMs = Number(process.hrtime.bigint() - start) / 1e6;
        result.afterHomeSnapshotResources = await page.evaluate(() => performance.getEntriesByType('resource').map(e => ({ pathname: new URL(e.name).pathname, type: e.initiatorType, startMs: e.startTime, durationMs: e.duration, transferBytes: e.transferSize, encodedBodyBytes: e.encodedBodySize })));
        result.ok = true;
      } catch (error) {
        result.ok = false;
        result.error = error.name; // Do not persist error text, which can contain URLs.
      } finally {
        results.push(result);
        writeFileSync(path.join(output, `run-${run}.json`), JSON.stringify(result, null, 2));
        await context.close();
      }
    }
  } finally {
    await browser.close();
    writeFileSync(path.join(output, 'environment.json'), JSON.stringify(metadata, null, 2));
    writeFileSync(path.join(output, 'summary.json'), JSON.stringify({ runs: results.length, succeeded: results.filter(r => r.ok).length, clickToUrlMs: results.filter(r => r.ok).map(r => r.clickToUrlMs), clickToCanvasVisibleMs: results.filter(r => r.ok).map(r => r.clickToCanvasVisibleMs) }, null, 2));
  }
  console.log(`Raw results: ${output}`);
  if (results.some(r => !r.ok)) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
