#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
/* Repeat local, anonymous Lighthouse runs. The server must already be running. */
const { spawnSync } = require('node:child_process');
const { mkdirSync, writeFileSync, realpathSync } = require('node:fs');
const path = require('node:path');

const usage = `Usage: node scripts/perf-lighthouse.cjs --lighthouse /absolute/path/to/lighthouse/cli/index.js --chrome /absolute/path/to/chrome [--port 1059] [--runs 5]
Runs /, /workshop and /pricing for mobile and desktop. Results go to artifacts/performance/.
Start an isolated production server separately with dummy credentials and external network access disabled.
Use only anonymous test data: reports and traces may contain URLs and page content.`;

function options(argv) {
  if (argv.includes('--help')) { console.log(usage); process.exit(0); }
  const result = { port: '1059', runs: '5' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    if (!['--lighthouse', '--chrome', '--port', '--runs'].includes(key) || !argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('Invalid arguments. Use --help.');
    result[key.slice(2)] = argv[i + 1];
  }
  for (const key of ['lighthouse', 'chrome']) {
    if (!result[key] || !path.isAbsolute(result[key])) throw new Error(`--${key} must be an absolute local path.`);
    result[key] = realpathSync(result[key]);
  }
  if (!/^\d+$/.test(result.port) || Number(result.port) < 1 || Number(result.port) > 65535) throw new Error('Invalid port.');
  if (!/^\d+$/.test(result.runs) || Number(result.runs) < 1 || Number(result.runs) > 20) throw new Error('Runs must be between 1 and 20.');
  return result;
}

function main() {
  const args = options(process.argv.slice(2));
  const root = path.resolve(__dirname, '..');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const output = path.join(root, 'artifacts', 'performance', `lighthouse-${stamp}`);
  mkdirSync(output, { recursive: true });
  const env = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: process.env.HOME || '/tmp', TMPDIR: process.env.TMPDIR || '/tmp', LANG: 'en_US.UTF-8', CHROME_PATH: args.chrome };
  const version = spawnSync(process.execPath, [args.lighthouse, '--version'], { encoding: 'utf8', env, timeout: 30000 });
  if (version.status !== 0) throw new Error('Cannot run Lighthouse. Check the provided CLI path.');
  const chromeVersion = spawnSync(args.chrome, ['--version'], { encoding: 'utf8', env, timeout: 30000 });
  if (chromeVersion.status !== 0) throw new Error('Cannot run Chrome. Check the provided browser path.');
  const git = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', env });
  const status = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8', env });
  writeFileSync(path.join(output, 'environment.json'), JSON.stringify({ createdAt: new Date().toISOString(), commit: git.status === 0 ? git.stdout.trim() : null, dirty: status.status === 0 ? status.stdout.trim().length > 0 : null, node: process.version, lighthouse: version.stdout.trim(), chrome: chromeVersion.stdout.trim(), port: Number(args.port), runs: Number(args.runs), routes: ['/', '/workshop', '/pricing'], presets: ['mobile', 'desktop'], note: 'Anonymous local lab runs; browser proxy blocks non-loopback. Server networking must be isolated separately. Raw data may contain URLs and page content.' }, null, 2));
  for (const [route, slug] of [['/', 'home'], ['/workshop', 'workshop'], ['/pricing', 'pricing']]) {
    for (const preset of ['mobile', 'desktop']) {
      for (let run = 1; run <= Number(args.runs); run++) {
        const file = path.join(output, `${slug}-${preset}-${run}.json`);
        const lighthouseArgs = [args.lighthouse, `http://localhost:${args.port}${route}`, '--only-categories=performance', '--output=json', `--output-path=${file}`, '--save-assets', '--quiet', '--chrome-flags=--headless --disable-background-networking --proxy-server=http://127.0.0.1:9'];
        if (preset === 'desktop') lighthouseArgs.push('--preset=desktop');
        console.log(`${slug} ${preset} ${run}/${args.runs}`);
        const result = spawnSync(process.execPath, lighthouseArgs, { cwd: root, env, encoding: 'utf8', timeout: 180000, maxBuffer: 1024 * 1024 });
        if (result.status !== 0) throw new Error(`Lighthouse failed for ${slug} ${preset} run ${run}; inspect the isolated server and CLI configuration.`);
      }
    }
  }
  console.log(`Raw reports and traces: ${output}`);
}

try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
