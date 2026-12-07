/* eslint-disable @typescript-eslint/no-require-imports */
// Static guard: the app never calls Supabase Storage. R2 (lib/storage/images.ts) is the only image store.
// scripts/copy-image-storage-r2.mjs is the one-time historical copy tool that still reads Supabase Storage;
// it lives outside the scanned folders and is listed here so the exception is explicit.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const SCANNED = ["app", "lib", "components", "proxy.ts"];
const ALLOWLIST = new Set(["scripts/copy-image-storage-r2.mjs"]);
const FORBIDDEN = ["storage.from(", "createSignedUrl", "createSignedUploadUrl", "/storage/v1/object"];
const EXTENSIONS = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;

function files(entry) {
  const full = path.join(root, entry);
  if (!fs.existsSync(full)) return [];
  if (fs.statSync(full).isFile()) return [entry];
  return fs.readdirSync(full, { withFileTypes: true }).flatMap((item) => {
    if (item.name === "node_modules" || item.name === ".next") return [];
    const child = path.join(entry, item.name);
    return item.isDirectory() ? files(child) : EXTENSIONS.test(item.name) ? [child] : [];
  });
}

test("no Supabase Storage call exists in app, lib, components or proxy", () => {
  const scanned = SCANNED.flatMap(files);
  assert.ok(scanned.length > 100, "the scan found the source tree");
  const hits = [];
  for (const file of scanned) {
    if (ALLOWLIST.has(file)) continue;
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const needle of FORBIDDEN) if (text.includes(needle)) hits.push(`${file}: ${needle}`);
    if (/\.storage\s*\.\s*from\b|\bsb\.storage\b|serverSupabase\(\)\.storage\b/.test(text)) hits.push(`${file}: .storage`);
  }
  assert.deepEqual(hits, []);
});

test("the removed Supabase Storage helpers stay removed", () => {
  assert.equal(fs.existsSync(path.join(root, "lib/storage/presign.ts")), false);
  const server = fs.readFileSync(path.join(root, "lib/supabase/server.ts"), "utf8");
  for (const name of ["signedUrl", "signedUrls", "storageObject"]) assert.doesNotMatch(server, new RegExp(`\\b${name}\\b`));
  const images = fs.readFileSync(path.join(root, "lib/storage/images.ts"), "utf8");
  assert.doesNotMatch(images, /signedUrl|storageObject|source_version/);
});

test("the dev server gets a local R2 binding so next dev never needs Supabase Storage", () => {
  const config = fs.readFileSync(path.join(root, "next.config.ts"), "utf8");
  assert.match(config, /initOpenNextCloudflareForDev/);
});

test("the historical copy tool is marked as such", () => {
  const header = fs.readFileSync(path.join(root, "scripts/copy-image-storage-r2.mjs"), "utf8").split("\n").slice(0, 12).join("\n");
  assert.match(header, /historical/i);
});
