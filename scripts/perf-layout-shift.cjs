#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
// Local lab check of the home feed's layout shift (CLS) and the elements that moved.
// Usage: node scripts/perf-layout-shift.cjs [port=1061] [runs=3]
// Start an isolated local production server first (docs/rebuild/common/sprint-perf-baseline.md).
// Non-local requests are aborted; the feed answers are synthetic and made in the browser.
const { chromium } = require('playwright');
const { mkdirSync, readdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { launchOptions } = require('./browser-launch.cjs');

const origin = `http://127.0.0.1:${Number(process.argv[2] ?? 1061)}`;
const runs = Number(process.argv[3] ?? 3);
const root = path.resolve(__dirname, '..');
const PAGE = 24, RANKED_MAX = 60; // lib/feed/pagination.ts
const PRESETS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true },
};
const settings = { style: null, aspect: null, light: null, distortion: null, renderMode: null };
const pictures = readdirSync(path.join(root, 'public', 'ex-feed')).filter((name) => name.endsWith('-400.webp')).sort().map((name) => `/ex-feed/${name}`);
const items = (total) => Array.from({ length: total }, (_, index) => {
  const base = { id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, figures: [], tags: [], createdAt: 1_700_000_000_000 - index, uses: index % 13, likes: 0, liked: false, mine: false, author: null };
  return index % 3 === 2
    ? { ...base, kind: 'pose', name: `합성 자세 ${index}`, scope: 'scene', thumbUrl: null, description: null, visibility: 'composition' }
    : { ...base, kind: 'result', image: pictures[index % pictures.length], aspect: 0.75, visibility: 'with_image', camera: null, settings, title: `합성 결과 ${index}` };
});

/** In the page: keeps every shift with the elements that moved. */
function observe() {
  window.__shifts = [];
  const name = (node) => {
    const element = node?.nodeType === 1 ? node : node?.parentElement;
    const owner = element?.closest('footer,section,nav,header,main');
    return element ? `${element.tagName.toLowerCase()} in ${owner?.getAttribute('aria-labelledby') ?? owner?.tagName.toLowerCase() ?? '?'}` : 'removed';
  };
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) window.__shifts.push({ at: entry.startTime, value: entry.value, input: entry.hadRecentInput, moved: entry.sources.map((source) => `${name(source.node)} ${Math.round(source.previousRect.top)}→${Math.round(source.currentRect.top)}`) });
  }).observe({ type: 'layout-shift', buffered: true });
}

/** Web Vitals CLS: the largest burst (gaps under 1 s, at most 5 s long). */
function cls(shifts) {
  let best = 0, sum = 0, start = 0, last = -Infinity;
  for (const shift of shifts.filter((entry) => !entry.input)) {
    if (shift.at - last > 1000 || shift.at - start > 5000) { sum = 0; start = shift.at; }
    sum += shift.value; last = shift.at; best = Math.max(best, sum);
  }
  return Math.round(best * 1000) / 1000;
}

const SCROLLS = {
  stay: async () => {},
  // What a reader does: steady wheel steps until the operator examples close the list.
  wheel: async (page) => {
    await page.mouse.move(200, 500);
    for (let step = 0; step < 250; step++) {
      await page.mouse.wheel(0, 240);
      await page.waitForTimeout(60);
      if (step > 20 && await page.evaluate(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2 && [...document.querySelectorAll('#feed span')].some((span) => span.textContent === '운영 예시'))) return;
    }
    throw Error('The end of the feed was not reached');
  },
  // The End key: jumps to the footer again and again while pages land.
  jump: async (page) => { for (let step = 0; step < 60; step++) { await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(60); } },
};

async function run(browser, preset, total, scroll, delay) {
  const feed = items(total);
  const context = await browser.newContext({ locale: "ko-KR", ...PRESETS[preset], serviceWorkers: 'block' });
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const answer = async (json) => { await new Promise((resolve) => setTimeout(resolve, delay)); return route.fulfill({ json }).catch(() => {}); };
    if (url.pathname === '/api/feed') {
      const offset = Number(url.searchParams.get('offset') ?? 0), end = offset + PAGE;
      return answer({ sort: 'popular', items: feed.slice(offset, Math.min(end, RANKED_MAX)), next: feed.length >= end && end < RANKED_MAX ? String(end) : null });
    }
    if (url.pathname === '/api/compositions/counts') return answer({ counts: Object.fromEntries((url.searchParams.get('keys') ?? '').split(',').filter(Boolean).map((key, index) => [key, index % 7])) });
    if (url.pathname === '/api/compositions/popular') return answer({ items: [] });
    return route.continue();
  });
  const page = await context.newPage();
  await page.addInitScript(observe);
  await page.goto(origin, { waitUntil: 'load' });
  await SCROLLS[scroll](page);
  await page.waitForTimeout(1200);
  const shifts = await page.evaluate(() => window.__shifts);
  await context.close();
  return { cls: cls(shifts), shifts };
}

async function main() {
  const browser = await chromium.launch(launchOptions({ args: ['--proxy-server=http://127.0.0.1:9'] }));
  const results = [];
  try {
    for (const preset of Object.keys(PRESETS)) for (const total of [0, 24, 60]) for (const scroll of Object.keys(SCROLLS)) for (const delay of [0, 400]) {
      const list = [];
      for (let index = 0; index < runs; index++) list.push(await run(browser, preset, total, scroll, delay));
      const worst = list.reduce((a, b) => (b.cls > a.cls ? b : a));
      results.push({ preset, total, scroll, delay, runs: list });
      console.log(`${preset} ${total} items, ${scroll}, answers after ${delay} ms: CLS ${list.map((entry) => entry.cls).join(' / ')}`);
      if (worst.cls > 0.1) for (const shift of worst.shifts.filter((entry) => entry.value > 0.05).slice(0, 3)) console.log(`    ${shift.value.toFixed(3)} ${shift.moved.slice(0, 3).join(' | ')}`);
    }
  } finally { await browser.close(); }
  const output = path.join(root, 'artifacts', 'performance');
  mkdirSync(output, { recursive: true });
  const file = path.join(output, `layout-shift-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(results));
  console.log(`Raw data: ${file}`);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
