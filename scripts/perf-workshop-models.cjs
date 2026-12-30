#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
// Measures local model requests and canvas visibility, not interactive readiness.
const { chromium } = require('playwright');
const { mkdirSync, realpathSync, writeFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

function options(argv) {
  if (argv.includes('--help')) {
    console.log('Usage: node scripts/perf-workshop-models.cjs --chrome /absolute/path/to/chrome [--port 11959] [--runs 5]');
    process.exit(0);
  }
  const args = { port: '11959', runs: '5' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    if (!['--chrome', '--port', '--runs'].includes(key) || !argv[i + 1] || argv[i + 1].startsWith('--')) throw Error('Invalid arguments; see --help');
    args[key.slice(2)] = argv[i + 1];
  }
  if (!args.chrome || !path.isAbsolute(args.chrome)) throw Error('Chrome must be an absolute path');
  args.chrome = realpathSync(args.chrome);
  if (!/^\d+$/.test(args.port) || +args.port < 1 || +args.port > 65535) throw Error('Invalid port');
  if (!/^\d+$/.test(args.runs) || +args.runs < 1 || +args.runs > 20) throw Error('Invalid runs');
  return args;
}

async function main() {
  const args = options(process.argv.slice(2));
  const root = path.resolve(__dirname, '..');
  const output = path.join(root, 'artifacts', 'performance', `workshop-models-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(output, { recursive: true });
  const git = (...a) => { const r = spawnSync('git', a, { cwd: root, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };
  const version = spawnSync(args.chrome, ['--version'], { encoding: 'utf8' });
  if (version.status !== 0) throw Error('Cannot execute Chrome');
  const conditions = {
    mobile: { viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true },
    desktop: { viewport: { width: 1350, height: 940 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
  };
  const meta = { createdAt: new Date().toISOString(), commit: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain') !== '', node: process.version, chrome: version.stdout.trim(), playwright: require('playwright/package.json').version, port: +args.port, runs: +args.runs, conditions, cache: 'new browser context per run; no CPU or network throttling', observation: '15 seconds after navigation; canvas visible is not proof that model rendering or interaction is ready', isolation: 'Browser non-loopback requests aborted; server egress isolation must be configured separately.' };
  writeFileSync(path.join(output, 'environment.json'), JSON.stringify(meta, null, 2));
  const browser = await chromium.launch({ executablePath: args.chrome, headless: true, args: ['--enable-unsafe-swiftshader', '--disable-background-networking', '--proxy-server=http://127.0.0.1:9'] });
  let failures = 0;
  try {
    for (const [device, condition] of Object.entries(conditions)) {
      for (let run = 1; run <= +args.runs; run++) {
        const context = await browser.newContext({ locale: "ko-KR", ...condition, serviceWorkers: 'block' });
        const page = await context.newPage();
        await context.route('**/*', route => {
          const url = new URL(route.request().url());
          return ['http:', 'https:'].includes(url.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.port === args.port ? route.continue() : route.abort();
        });
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        const pending = new Map();
        const models = [];
        let navigationStart = null;
        cdp.on('Network.requestWillBeSent', event => {
          const url = new URL(event.request.url);
          if (event.type === 'Document' && url.pathname === '/workshop' && navigationStart === null) navigationStart = event.timestamp;
          if (url.hostname !== 'localhost' || url.port !== args.port || !['/models/bony.glb', '/models/ultimate-bony.glb'].includes(url.pathname)) return;
          const item = { path: url.pathname, startSeconds: event.timestamp, fromCache: false };
          models.push(item);
          pending.set(event.requestId, item);
        });
        cdp.on('Network.responseReceived', event => {
          const item = pending.get(event.requestId);
          if (item) Object.assign(item, { status: event.response.status, fromCache: !!(event.response.fromDiskCache || event.response.fromServiceWorker), resourceBytes: event.response.encodedDataLength });
        });
        cdp.on('Network.loadingFinished', event => {
          const item = pending.get(event.requestId);
          if (item) { item.finishSeconds = event.timestamp; item.transferredBytes = event.encodedDataLength; pending.delete(event.requestId); }
        });
        cdp.on('Network.loadingFailed', event => {
          const item = pending.get(event.requestId);
          if (item) { item.failed = true; item.finishSeconds = event.timestamp; pending.delete(event.requestId); }
        });
        const result = { device, run, navigationStatus: null, canvasVisibleMs: null, models, errors: [] };
        try {
          const response = await page.goto(`http://localhost:${args.port}/workshop`, { waitUntil: 'domcontentloaded', timeout: 30000 });
          result.navigationStatus = response?.status() ?? null;
          if (result.navigationStatus !== 200) throw Error('Unexpected HTTP status');
          const canvas = page.locator('canvas').first();
          await canvas.waitFor({ state: 'visible', timeout: 15000 });
          result.canvasVisibleMs = await page.evaluate(() => performance.now());
          const remaining = await page.evaluate(() => Math.max(0, 15000 - performance.now()));
          await page.waitForTimeout(remaining);
        } catch (error) { failures++; result.errors.push(error.name || 'Error'); }
        finally {
          for (const item of models) {
            item.startMs = navigationStart === null ? null : (item.startSeconds - navigationStart) * 1000;
            item.finishMs = navigationStart === null || item.finishSeconds === undefined ? null : (item.finishSeconds - navigationStart) * 1000;
            delete item.startSeconds; delete item.finishSeconds;
          }
          writeFileSync(path.join(output, `${device}-${run}.json`), JSON.stringify(result, null, 2));
          await context.close();
          console.log(`${device} ${run}/${args.runs}: ${result.errors.length ? 'failed' : 'complete'}`);
        }
      }
    }
  } finally { await browser.close(); }
  console.log(`Raw data: ${output}`);
  if (failures) process.exitCode = 1;
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
