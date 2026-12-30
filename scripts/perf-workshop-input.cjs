#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
// Local lab check of the workshop: entry (canvas, 3D model) and the delay from a press to the next paint.
// Usage: node scripts/perf-workshop-input.cjs [port=1061] [runs=5]
// Start an isolated local production server first (docs/rebuild/common/sprint-perf-baseline.md).
// Press-to-paint comes from the Event Timing API, which INP is built from. Presses start after the
// model has arrived. Non-local requests are aborted.
const { chromium } = require('playwright');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { launchOptions } = require('./browser-launch.cjs');

const origin = `http://127.0.0.1:${Number(process.argv[2] ?? 1061)}`;
const runs = Number(process.argv[3] ?? 5);
const STORAGE_KEY = 'clicktoon:pose:ultimate:last:v2';
const PRESETS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
/** 9 Mbit/s down, 1.5 Mbit/s up, 60 ms; CPU 4 times slower. */
const SLOW = { offline: false, latency: 60, downloadThroughput: 9_000_000 / 8, uploadThroughput: 1_500_000 / 8 };
const PRESSES = [['pose tab', 'tab', '자세'], ['first pose', 'button', '만세'], ['second pose', 'button', '만세'], ['character tab', 'tab', '캐릭터']];

const summary = (values) => {
  const list = values.filter((value) => typeof value === 'number').sort((a, b) => a - b);
  return list.length ? `${Math.round(list[Math.floor(list.length / 2)])} [${Math.round(list[0])}-${Math.round(list[list.length - 1])}] n=${list.length}` : 'n/a';
};

async function run(browser, preset, slow) {
  const context = await browser.newContext({ locale: "ko-KR", ...PRESETS[preset], serviceWorkers: 'block' });
  await context.addInitScript(() => {
    localStorage.setItem('clicktoon:photo-intro-seen:guest', '1'); localStorage.setItem("clicktoon:workshop-guide-seen", "1");
    window.__events = [];
    new PerformanceObserver((list) => { for (const entry of list.getEntries()) if (entry.interactionId) window.__events.push(entry.duration); }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
  });
  await context.route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
  const page = await context.newPage();
  if (slow) {
    const session = await context.newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.emulateNetworkConditions', SLOW);
    await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  const result = {};
  await page.goto(`${origin}/workshop`, { waitUntil: 'domcontentloaded' });
  await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 60000 });
  result.canvas = await page.evaluate(() => performance.now());
  const model = await page.waitForFunction(() => performance.getEntriesByType('resource').find((entry) => entry.name.endsWith('.glb') && entry.responseEnd > 0)?.responseEnd, null, { timeout: 60000 });
  result.model = await model.jsonValue();
  const before = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  for (const [name, role, label] of PRESSES) {
    const seen = await page.evaluate(() => window.__events.length);
    const target = page.getByRole(role, { name: label, exact: true });
    await (preset === 'mobile' ? target.tap() : target.click());
    await page.waitForTimeout(slow ? 1500 : 700);
    // Nothing recorded means the press painted within 16 ms.
    result[name] = Math.max(16, ...await page.evaluate((from) => window.__events.slice(from), seen));
  }
  if (await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY) === before) throw Error('The pose did not change');
  await context.close();
  return result;
}

async function main() {
  const browser = await chromium.launch(launchOptions({ args: ['--enable-unsafe-swiftshader', '--proxy-server=http://127.0.0.1:9'] }));
  const results = [];
  try {
    for (const slow of [false, true]) for (const preset of Object.keys(PRESETS)) {
      const list = [];
      for (let index = 0; index < runs; index++) list.push(await run(browser, preset, slow));
      results.push({ preset, slow, runs: list });
      console.log(`${preset}, ${slow ? 'CPU 4x slower and fast 4G' : 'no throttling'} (ms, median [min-max])`);
      for (const name of Object.keys(list[0])) console.log(`    ${name}: ${summary(list.map((entry) => entry[name]))}`);
    }
  } finally { await browser.close(); }
  const output = path.join(__dirname, '..', 'artifacts', 'performance');
  mkdirSync(output, { recursive: true });
  const file = path.join(output, `workshop-input-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(results));
  console.log(`Raw data: ${file}`);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
