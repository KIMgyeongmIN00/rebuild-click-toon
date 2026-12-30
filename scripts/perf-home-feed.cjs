#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
// Anonymous local lab measurement of the home feed and the workshop with synthetic,
// in-browser answers. Nothing leaves the machine: non-local requests are aborted and
// /api/feed, /api/compositions/* are answered here, mirroring the server's paging rules.
const { chromium } = require('playwright');
const { mkdirSync, writeFileSync, readdirSync, readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { launchOptions } = require('./browser-launch.cjs');

const help = `Usage: node scripts/perf-home-feed.cjs --label before|after [--port 1061] [--runs 5] [--only feed,freshness,workshop | --only summary] [--network none|fast4g]
Start an isolated local production server first (dummy loopback Supabase, analytics off). No server is started here.
feed:      home with 0/24/48/60 synthetic shared items (mobile 412 and desktop 1440), scrolled to the end.
freshness: one desktop tab with 24 items on a fake clock: focus at 15 s and 45 s, then idle to 5 minutes.
workshop:  empty, legacy and mixed scenes: model requests, canvas, capture and first pose change (desktop), models and canvas (mobile).
--network fast4g throttles the workshop runs only (9 Mbit/s down, 1.5 Mbit/s up, 60 ms latency, Chrome DevTools protocol).
summary:   no browser; prints median [min-max] of the stored runs of --label.
Raw results go to artifacts/performance/sprint-DI/<label>/. No request header, cookie or body of the app is stored.`;

function options(argv) {
  if (argv.includes('--help')) { console.log(help); process.exit(0); }
  const args = { port: '1061', runs: '5', only: 'feed,freshness,workshop', network: 'none' };
  for (let i = 0; i < argv.length; i += 2) {
    if (!['--label', '--port', '--runs', '--only', '--network'].includes(argv[i]) || !argv[i + 1] || argv[i + 1].startsWith('--')) throw Error('Invalid arguments; see --help');
    args[argv[i].slice(2)] = argv[i + 1];
  }
  if (!/^[a-z0-9-]{1,40}$/.test(args.label ?? '')) throw Error('--label is required (letters, digits, dashes)');
  if (!/^\d+$/.test(args.port) || +args.port < 1 || +args.port > 65535) throw Error('Invalid port');
  if (!['none', 'fast4g'].includes(args.network)) throw Error('Invalid network');
  if (!/^\d+$/.test(args.runs) || +args.runs < 1 || +args.runs > 20) throw Error('Invalid runs');
  return args;
}

const PAGE = 24, RANKED_MAX = 60; // lib/feed/pagination.ts
const PRESETS = {
  mobile: { viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
};
const LAUNCH_ARGS = ['--enable-unsafe-swiftshader', '--disable-background-networking', '--proxy-server=http://127.0.0.1:9'];
const settings = { style: null, aspect: null, light: null, distortion: null, renderMode: null };
const uuid = (index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
/** 7-day uses of a synthetic shared item: zeros and positives, never equal to an example's count. */
const sharedUses = (index) => (index * 7) % 13;
/** 7-day uses the synthetic counts endpoint gives a default composition. */
const exampleUses = (key) => 100 + [...key].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 40;

function syntheticItems(total, pictures) {
  return Array.from({ length: total }, (_, index) => {
    const counts = { uses: sharedUses(index), likes: index % 5, liked: false, mine: false, author: null };
    // Every third item is a public saved pose, the rest are results with a local picture.
    if (index % 3 === 2) return { kind: 'pose', id: uuid(index), name: `합성 자세 ${index}`, scope: 'scene', figures: [], tags: [], thumbUrl: null, description: null, visibility: 'composition', createdAt: 1_700_000_000_000 - index, ...counts };
    return { kind: 'result', id: uuid(index), image: pictures[index % pictures.length], aspect: 0.75, createdAt: 1_700_000_000_000 - index, visibility: 'with_image', figures: [], camera: null, settings, title: `합성 결과 ${index}`, tags: [], ...counts };
  });
}

/** Same rules as app/api/feed/route.ts for the ranked sorts. */
function feedPage(items, rawOffset) {
  const offset = /^\d{1,3}$/.test(rawOffset ?? '') && +rawOffset < RANKED_MAX ? +rawOffset : 0;
  const fetched = items.slice(0, Math.min(offset + PAGE, RANKED_MAX));
  const end = offset + PAGE;
  return { sort: 'popular', items: fetched.slice(offset), next: fetched.length >= end && end < RANKED_MAX ? String(end) : null };
}

/** Same rules as app/api/compositions/counts/route.ts: valid keys, the first 50, zero by default. */
function countsAnswer(rawKeys, items) {
  const keys = [...new Set(rawKeys.split(',').filter((key) => /^(preset|duo|saved|result):[A-Za-z0-9_-]{1,64}$/.test(key)))].slice(0, 50);
  const byId = new Map(items.map((item) => [item.id, item.uses]));
  return { counts: Object.fromEntries(keys.map((key) => [key, /^(result|saved):/.test(key) ? byId.get(key.split(':')[1]) ?? 0 : exampleUses(key)])) };
}

async function route(context, origin, items, log) {
  await context.route('**/*', async (request) => {
    const url = new URL(request.request().url());
    if (url.origin !== origin) { log.blocked += 1; return request.abort(); }
    const record = (name, body, extra) => {
      const text = JSON.stringify(body);
      log.api.push({ name, pathAndQueryBytes: Buffer.byteLength(url.pathname + url.search), responseBytes: Buffer.byteLength(text), ...extra });
      return request.fulfill({ status: 200, contentType: 'application/json', body: text });
    };
    if (url.pathname === '/api/feed') return record('feed', feedPage(items, url.searchParams.get('offset')), { offset: url.searchParams.get('offset') ?? '0' });
    if (url.pathname === '/api/compositions/counts') {
      const raw = url.searchParams.get('keys') ?? '';
      const answer = countsAnswer(raw, items);
      const sent = raw.split(',').filter(Boolean);
      return record('counts', answer, { keysSent: sent.length, sharedKeysSent: sent.filter((key) => /^(result|saved):/.test(key)).length, keysAnswered: Object.keys(answer.counts).length });
    }
    if (url.pathname === '/api/compositions/popular') return record('popular', { items: [] }, {});
    if (url.pathname.startsWith('/api/')) log.otherApi.push(url.pathname);
    return request.continue();
  });
}

const vitalsScript = () => {
  window.__vitals = { lcp: null, cls: 0 };
  new PerformanceObserver((list) => { for (const entry of list.getEntries()) window.__vitals.lcp = entry.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((list) => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__vitals.cls += entry.value; }).observe({ type: 'layout-shift', buffered: true });
};

/** What the page shows: every card's title and its "이 구도로 N", in DOM order per column. */
const readCards = () => [...document.querySelectorAll('#feed li')].filter((card) => card.getAttribute('aria-hidden') !== 'true').map((card) => ({
  title: card.querySelector('p')?.textContent ?? '',
  example: [...card.querySelectorAll('span')].some((span) => span.textContent === '운영 예시'),
  uses: Number([...card.querySelectorAll('span')].map((span) => (span.textContent.match(/^\s*이 구도로 (\d+)\s*$/) ?? [])[1]).find(Boolean) ?? NaN),
}));

async function feedRun(browser, origin, preset, total, pictures) {
  const items = syntheticItems(total, pictures);
  const log = { api: [], otherApi: [], blocked: 0 };
  const context = await browser.newContext({ locale: "ko-KR", ...PRESETS[preset], serviceWorkers: 'block' });
  await route(context, origin, items, log);
  const page = await context.newPage();
  await page.addInitScript(vitalsScript);
  await page.addInitScript(() => performance.setResourceTimingBufferSize(2000));
  const result = { preset, total, ok: false };
  try {
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 60000 });
    // First real card: a shared item, or an operator example when nothing is shared.
    result.firstCardMs = await page.evaluate(() => new Promise((resolve) => {
      const check = () => [...document.querySelectorAll('#feed li')].some((card) => card.getAttribute('aria-hidden') !== 'true') ? resolve(performance.now()) : requestAnimationFrame(check);
      check();
    }));
    // Scroll until every page is in and the examples close the list.
    const deadline = Date.now() + 60000;
    for (;;) {
      const state = await page.evaluate((read) => { window.scrollTo(0, document.documentElement.scrollHeight); return (0, eval)(`(${read})`)(); }, readCards.toString());
      if (state.filter((card) => !card.example).length === total && state.some((card) => card.example)) break;
      if (Date.now() > deadline) throw Error('Timeout');
      await page.waitForTimeout(50);
    }
    result.allCardsMs = await page.evaluate(() => performance.now());
    await page.waitForTimeout(1500); // trailing count requests and pictures
    result.cards = await page.evaluate((read) => (0, eval)(`(${read})`)(), readCards.toString());
    result.vitals = await page.evaluate(() => window.__vitals);
    result.resources = await page.evaluate(() => {
      const sum = (type) => { const list = performance.getEntriesByType('resource').filter((entry) => type(entry)); return { count: list.length, transferBytes: list.reduce((total, entry) => total + entry.transferSize, 0), encodedBytes: list.reduce((total, entry) => total + entry.encodedBodySize, 0) }; };
      return { images: sum((entry) => entry.initiatorType === 'img'), scripts: sum((entry) => new URL(entry.name).pathname.endsWith('.js')), all: sum(() => true) };
    });
    // Correctness of what is displayed, against the synthetic truth.
    const expected = new Map(items.map((item) => [item.kind === 'result' ? item.title : item.name, item.uses]));
    const shared = result.cards.filter((card) => !card.example);
    result.sharedShown = shared.length;
    result.sharedUsesWrong = shared.filter((card) => expected.get(card.title) !== card.uses).length;
    result.examplesShown = result.cards.length - shared.length;
    result.examplesWithoutCount = result.cards.filter((card) => card.example && !(card.uses >= 100)).length;
    result.ok = true;
  } catch (error) { result.error = error.name || 'Error'; }
  result.api = log.api; result.otherApi = log.otherApi; result.blockedRequests = log.blocked;
  await context.close();
  return result;
}

async function freshnessRun(browser, origin, pictures) {
  const items = syntheticItems(24, pictures);
  const log = { api: [], otherApi: [], blocked: 0 };
  const context = await browser.newContext({ locale: "ko-KR", ...PRESETS.desktop, serviceWorkers: 'block' });
  await route(context, origin, items, log);
  const page = await context.newPage();
  await page.clock.install();
  const result = { ok: false, phases: [] };
  const cut = (name) => { result.phases.push({ name, ...Object.fromEntries(['feed', 'counts', 'popular'].map((kind) => [kind, log.api.filter((entry) => entry.name === kind).length])), countsKeysSent: log.api.filter((entry) => entry.name === 'counts').reduce((sum, entry) => sum + entry.keysSent, 0), other: log.otherApi.length }); log.api.length = 0; log.otherApi.length = 0; };
  const focus = () => page.evaluate(() => { window.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
  try {
    await page.goto(origin, { waitUntil: 'load', timeout: 60000 });
    for (let step = 0; step < 40; step++) {
      const done = await page.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight); return [...document.querySelectorAll('#feed span')].some((span) => span.textContent === '운영 예시'); });
      await page.clock.runFor(100);
      if (done) break;
    }
    await page.waitForTimeout(500);
    cut('load (to about 4 s of page time)');
    await page.clock.runFor(11000); await focus(); await page.waitForTimeout(500);
    cut('focus at about 15 s');
    await page.clock.runFor(30000); await focus(); await page.waitForTimeout(500);
    cut('focus at about 45 s');
    for (let second = 45; second < 300; second += 15) { await page.clock.runFor(15000); await page.waitForTimeout(100); }
    await page.waitForTimeout(500);
    cut('idle from 45 s to 5 min');
    result.ok = true;
  } catch (error) { result.error = error.name || 'Error'; }
  await context.close();
  return result;
}

const STORAGE_KEY = 'clicktoon:pose:ultimate:last:v2';
const FIXTURE_ID = '11111111-2222-4333-8444-555555555555';

async function workshopRun(browser, origin, preset, mode, original, network) {
  const context = await browser.newContext({ locale: "ko-KR", ...PRESETS[preset], serviceWorkers: 'block', acceptDownloads: true });
  await context.addInitScript(() => { localStorage.setItem('clicktoon:photo-intro-seen:guest', '1'); localStorage.setItem("clicktoon:workshop-guide-seen", "1"); });
  let scene = null;
  if (mode !== 'empty') {
    scene = structuredClone(original);
    const legacy = structuredClone(scene.figures[0]);
    legacy.id = 'legacy-fixture';
    delete legacy.ultimateRigPose;
    scene.figures = mode === 'legacy' ? [legacy] : [legacy, { ...structuredClone(scene.figures[0]), id: 'ultimate-fixture' }];
  }
  const models = [];
  await context.route('**/*', (request) => {
    const url = new URL(request.request().url());
    if (url.origin !== origin) return request.abort();
    if (scene && url.pathname === `/api/feed/${FIXTURE_ID}`) return request.fulfill({ json: { item: { kind: 'result', figures: scene.figures, camera: scene.camera, settings: { aspect: scene.aspect }, extraPrompt: null } } });
    return request.continue();
  });
  const page = await context.newPage();
  if (network === 'fast4g') {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: 9_000_000 / 8, uploadThroughput: 1_500_000 / 8 });
  }
  const result = { preset, mode, network, ok: false, models, canvasVisibleMs: null, captureReadyMs: null, firstPoseChangeMs: null };
  try {
    await page.goto(`${origin}/workshop${scene ? `?from=${FIXTURE_ID}` : ''}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 30000 });
    result.canvasVisibleMs = await page.evaluate(() => performance.now());
    const figures = scene ? scene.figures.length : 1;
    await page.waitForFunction(({ key, count }) => { try { return JSON.parse(localStorage.getItem(key)).figures.length === count; } catch { return false; } }, { key: STORAGE_KEY, count: figures }, { timeout: 30000 });
    if (preset === 'desktop') {
      await page.getByRole('tab', { name: '자세', exact: true }).click();
      // Capture is refused with a notice while a model is still loading: retry until a file comes.
      for (let attempt = 0; attempt < 60 && result.captureReadyMs === null; attempt++) {
        const download = page.waitForEvent('download', { timeout: 500 }).catch(() => null);
        await page.getByRole('button', { name: '캔버스 캡처' }).click();
        if (await download) result.captureReadyMs = await page.evaluate(() => performance.now());
      }
      // First pose change: a preset press until the stored scene differs.
      const before = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
      const started = await page.evaluate(() => performance.now());
      await page.getByRole('button', { name: '만세', exact: true }).click();
      const changed = await page.waitForFunction(({ key, value }) => localStorage.getItem(key) !== value ? performance.now() : false, { key: STORAGE_KEY, value: before }, { timeout: 10000 }).then((handle) => handle.jsonValue()).catch(() => null);
      result.firstPoseChangeMs = changed === null ? null : changed - started;
    }
    await page.waitForTimeout(2000); // a late model request still counts
    for (const entry of await page.evaluate(() => performance.getEntriesByType('resource').filter((item) => item.name.endsWith('.glb')).map((item) => ({ path: new URL(item.name).pathname, startMs: item.startTime, finishMs: item.responseEnd, transferBytes: item.transferSize, encodedBytes: item.encodedBodySize })))) models.push(entry);
    result.ok = true;
  } catch (error) { result.error = error.name || 'Error'; }
  await context.close();
  return result;
}

const stat = (values) => {
  const list = values.filter((value) => typeof value === 'number' && !Number.isNaN(value)).sort((a, b) => a - b);
  if (!list.length) return 'n/a';
  const middle = list.length % 2 ? list[(list.length - 1) / 2] : (list[list.length / 2 - 1] + list[list.length / 2]) / 2;
  const round = (value) => Math.round(value * 1000) / 1000;
  return `${round(middle)} [${round(list[0])}-${round(list[list.length - 1])}] n=${list.length}`;
};

/** Median [min-max] per scenario from the stored runs. */
function summarize(output) {
  const groups = new Map();
  for (const name of readdirSync(output).filter((file) => /-\d+\.json$/.test(file)).sort()) {
    const key = name.replace(/-\d+\.json$/, '');
    groups.set(key, [...(groups.get(key) ?? []), JSON.parse(readFileSync(path.join(output, name), 'utf8'))]);
  }
  for (const [key, runs] of groups) {
    const line = (label, pick) => console.log(`${key} | ${label} | ${stat(runs.map(pick))}`);
    console.log(`${key} | ok | ${runs.filter((run) => run.ok).length}/${runs.length}`);
    if (key.startsWith('feed-')) {
      const counts = (run) => run.api.filter((entry) => entry.name === 'counts');
      const sum = (run, field) => counts(run).reduce((total, entry) => total + entry[field], 0);
      line('counts requests', (run) => counts(run).length);
      console.log(`${key} | counts keys per request | ${[...new Set(runs.map((run) => counts(run).map((entry) => entry.keysSent).join('/')))].join(' ; ')}`);
      line('counts keys sent', (run) => sum(run, 'keysSent'));
      line('counts shared keys sent', (run) => sum(run, 'sharedKeysSent'));
      line('counts keys dropped by the 50 limit', (run) => sum(run, 'keysSent') - sum(run, 'keysAnswered'));
      line('counts path+query bytes', (run) => sum(run, 'pathAndQueryBytes'));
      line('counts largest path+query bytes', (run) => Math.max(...counts(run).map((entry) => entry.pathAndQueryBytes)));
      line('counts response bytes', (run) => sum(run, 'responseBytes'));
      line('feed requests', (run) => run.api.filter((entry) => entry.name === 'feed').length);
      line('shared cards shown', (run) => run.sharedShown);
      line('shared cards with a wrong count', (run) => run.sharedUsesWrong);
      line('examples shown', (run) => run.examplesShown);
      line('examples without a count', (run) => run.examplesWithoutCount);
      line('first card ms', (run) => run.firstCardMs);
      line('all cards ms', (run) => run.allCardsMs);
      line('LCP ms', (run) => run.vitals?.lcp);
      line('CLS', (run) => run.vitals?.cls);
      line('image requests', (run) => run.resources?.images.count);
      line('image transfer bytes', (run) => run.resources?.images.transferBytes);
      line('script transfer bytes', (run) => run.resources?.scripts.transferBytes);
      line('all transfer bytes', (run) => run.resources?.all.transferBytes);
    } else if (key.startsWith('freshness')) {
      for (const [index, phase] of runs[0].phases.entries()) for (const field of ['feed', 'counts', 'popular', 'countsKeysSent', 'other']) line(`${phase.name} | ${field}`, (run) => run.phases[index]?.[field]);
    } else if (key.startsWith('workshop-')) {
      console.log(`${key} | models requested | ${[...new Set(runs.map((run) => run.models.map((model) => model.path).sort().join(' + ')))].join(' ; ')}`);
      line('model transfer bytes', (run) => run.models.reduce((total, model) => total + model.transferBytes, 0));
      line('last model finish ms', (run) => Math.max(...run.models.map((model) => model.finishMs)));
      line('canvas visible ms', (run) => run.canvasVisibleMs);
      line('capture ready ms', (run) => run.captureReadyMs);
      line('first pose change ms', (run) => run.firstPoseChangeMs);
    }
  }
  for (const folder of readdirSync(output).filter((name) => name.startsWith('home-workshop-')).sort()) {
    const data = JSON.parse(readFileSync(path.join(output, folder, 'summary.json'), 'utf8'));
    console.log(`${folder} | ok | ${data.succeeded}/${data.runs}`);
    console.log(`${folder} | click to URL ms | ${stat(data.clickToUrlMs)}`);
    console.log(`${folder} | click to canvas visible ms | ${stat(data.clickToCanvasVisibleMs)}`);
  }
}

async function main() {
  const args = options(process.argv.slice(2));
  const root = path.resolve(__dirname, '..');
  const origin = `http://127.0.0.1:${args.port}`;
  const output = path.join(root, 'artifacts', 'performance', 'sprint-DI', args.label);
  if (args.only === 'summary') return summarize(output);
  mkdirSync(output, { recursive: true });
  const git = (...list) => { const run = spawnSync('git', list, { cwd: root, encoding: 'utf8' }); return run.status === 0 ? run.stdout.trim() : null; };
  const pictures = readdirSync(path.join(root, 'public', 'ex-feed')).filter((name) => name.endsWith('-400.webp')).sort().map((name) => `/ex-feed/${name}`);
  const browser = await chromium.launch(launchOptions({ args: LAUNCH_ARGS }));
  const only = args.only.split(',');
  const runs = +args.runs;
  writeFileSync(path.join(output, 'environment.json'), JSON.stringify({ createdAt: new Date().toISOString(), commit: git('rev-parse', 'HEAD'), changedFiles: (git('status', '--porcelain') ?? '').split('\n').filter(Boolean).map((line) => line.slice(3)), node: process.version, chrome: browser.version(), playwright: require('playwright/package.json').version, origin, runs, only, workshopNetwork: args.network, presets: PRESETS, data: 'synthetic feed, counts and popular answers fulfilled in the browser; pictures are local public/ex-feed files', cache: 'new browser context per run; no CPU or network throttling', isolation: 'non-local browser requests aborted; the server points at a loopback dummy database' }, null, 2));
  let failures = 0;
  const save = (name, result) => { if (!result.ok) failures += 1; writeFileSync(path.join(output, `${name}.json`), JSON.stringify(result, null, 2)); console.log(`${name}: ${result.ok ? 'complete' : 'failed'}`); };
  try {
    if (only.includes('feed')) for (const preset of Object.keys(PRESETS)) for (const total of [0, 24, 48, 60]) for (let run = 1; run <= runs; run++) save(`feed-${preset}-${total}-${run}`, await feedRun(browser, origin, preset, total, pictures));
    if (only.includes('freshness')) for (let run = 1; run <= runs; run++) save(`freshness-${run}`, await freshnessRun(browser, origin, pictures));
    if (only.includes('workshop')) {
      const seed = await browser.newContext({ locale: "ko-KR", ...PRESETS.desktop });
      const page = await seed.newPage();
      await seed.route('**/*', (request) => new URL(request.request().url()).origin === origin ? request.continue() : request.abort());
      await page.goto(`${origin}/workshop`, { waitUntil: 'load', timeout: 60000 });
      await page.waitForFunction((key) => localStorage.getItem(key), STORAGE_KEY, { timeout: 30000 });
      const original = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
      await seed.close();
      for (const preset of Object.keys(PRESETS)) for (const mode of ['empty', 'legacy', 'mixed']) for (let run = 1; run <= runs; run++) save(`workshop-${preset}-${mode}-${run}`, await workshopRun(browser, origin, preset, mode, original, args.network));
    }
  } finally { await browser.close(); }
  console.log(`Raw data: ${output}`);
  if (failures) process.exitCode = 1;
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
