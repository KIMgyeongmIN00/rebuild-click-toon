/* eslint-disable @typescript-eslint/no-require-imports */
// Part of `npm run cf:build`. Sends the browser source maps to Sentry, then removes them from the
// files that are deployed: a map contains the original source. `check` stops a deploy that has any.
//
// Upload needs SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT, from the environment or from
// .env.sentry-build-plugin (git-ignored, never read by the app). Without them the maps are only removed.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { parseEnv } = require("node:util");

const NAMES = ["SENTRY_AUTH_TOKEN", "SENTRY_ORG", "SENTRY_PROJECT"];
const files = (dir, test) => fs.existsSync(dir)
  ? fs.readdirSync(dir, { recursive: true }).map(String).filter(test).map((file) => path.join(dir, file)) : [];
const maps = (dir) => files(dir, (file) => file.endsWith(".map"));

function settings(root, env = process.env) {
  const file = path.join(root, ".env.sentry-build-plugin");
  const stored = fs.existsSync(file) ? parseEnv(fs.readFileSync(file, "utf8")) : {};
  const values = Object.fromEntries(NAMES.map((name) => [name, (env[name] || stored[name] || "").trim()]));
  return NAMES.every((name) => values[name]) ? values : null;
}

/** Deletes the maps and the comments that point to them. Returns how many maps were removed. */
function strip(assets) {
  const found = maps(assets);
  for (const file of found) fs.rmSync(file);
  for (const file of files(assets, (name) => /\.(?:js|css)$/.test(name))) {
    const text = fs.readFileSync(file, "utf8");
    const clean = text.replace(/\n?(?:\/\/# sourceMappingURL=\S+\.map|\/\*# sourceMappingURL=\S+\.map\s*\*\/)\s*$/, "\n");
    if (clean !== text) fs.writeFileSync(file, clean);
  }
  return found.length;
}

function check(assets) {
  const left = maps(assets);
  if (left.length) throw new Error(`${left.length} source maps would be public; run npm run cf:build again`);
}

function upload(root, assets, values, run = spawnSync) {
  // Not --no-rewrite: that leaves the debug ids out of the upload, and Sentry then finds no map.
  // Turbopack already wrote the ids, so no file changes.
  const result = run(path.join(root, "node_modules/.bin/sentry"),
    ["sourcemap", "upload", path.join(assets, "_next/static/chunks"), "--url-prefix", "app:///static/chunks/"],
    { env: { PATH: process.env.PATH, HOME: process.env.HOME, SENTRY_CLI_NO_TELEMETRY: "1", SENTRY_CLI_NO_UPDATE_CHECK: "1", ...values }, encoding: "utf8" });
  if (result.status === 0) return;
  const detail = `${result.stderr ?? ""}${result.stdout ?? ""}${result.error?.message ?? ""}`.replaceAll(values.SENTRY_AUTH_TOKEN, "[token]");
  throw new Error(`Source map upload failed: ${detail.trim().slice(0, 600)}`);
}

function main(root, command) {
  const assets = path.join(root, ".open-next/assets");
  if (command === "check") return check(assets);
  try {
    if (!maps(assets).length) return console.log("Source maps: none built (browser error reporting is off)");
    const values = settings(root);
    if (values) { upload(root, assets, values); console.log("Source maps: uploaded to Sentry"); }
    else console.warn(`Source maps: NOT uploaded, set ${NAMES.join(", ")}. Browser errors will show minified code.`);
  } finally {
    // Also after a failed upload: nothing may leave them in the deployable files.
    const removed = strip(assets);
    if (removed) console.log(`Source maps: removed ${removed} from the deployed files`);
  }
}

if (require.main === module) {
  try { main(process.cwd(), process.argv[2]); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { check, main, settings, strip, upload };
