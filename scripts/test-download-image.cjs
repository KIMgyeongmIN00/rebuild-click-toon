/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
};
const { downloadBaseName, nextDownloadFileName, downloadGenerationResult } = require("../lib/ui/download-image.ts");

function memoryStorage() {
  const map = new Map();
  return { getItem: (key) => (map.has(key) ? map.get(key) : null), setItem: (key, value) => map.set(key, String(value)), map };
}

test("file stem follows the workshop convention", () => {
  assert.equal(downloadBaseName(["카일"]), "카일");
  assert.equal(downloadBaseName(["카일", "리아", "카일"]), "카일_리아");
  assert.equal(downloadBaseName(['a/b:c*?"<>|d']), "abcd");
  assert.equal(downloadBaseName(["가".repeat(50)]), "가".repeat(40));
});

test("removed or empty names fall back to 클릭툰", () => {
  assert.equal(downloadBaseName([]), "클릭툰");
  assert.equal(downloadBaseName(["(삭제됨)"]), "클릭툰");
  assert.equal(downloadBaseName(["  ", null, undefined]), "클릭툰");
  assert.equal(downloadBaseName(["/:*"]), "클릭툰");
});

test("numbered names count per stem with the workshop key", () => {
  const storage = memoryStorage();
  assert.equal(nextDownloadFileName("카일", storage), "카일-1.png");
  assert.equal(nextDownloadFileName("카일", storage), "카일-2.png");
  assert.equal(nextDownloadFileName("리아", storage), "리아-1.png");
  assert.equal(storage.map.get("clicktoon:download-count:카일"), "2");
});

test("blocked storage starts from 1", () => {
  const throwing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(nextDownloadFileName("카일", throwing), "카일-1.png");
  assert.equal(nextDownloadFileName("카일", null), "카일-1.png");
});

async function withFetch(handler, run) {
  const original = global.fetch;
  const calls = [];
  global.fetch = async (url, init) => { calls.push(String(url)); return handler(String(url), init); };
  try { return await run(calls); } finally { global.fetch = original; }
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("asks the owner-checked detail API for a fresh original URL", async () => {
  await withFetch((url) => (url.startsWith("/api/") ? json(404, { error: "not found" }) : new Response("", { status: 500 })), async (calls) => {
    assert.equal(await downloadGenerationResult("gen/1", "a.png"), "missing");
    assert.deepEqual(calls, ["/api/generations/gen%2F1"]);
  });
});

test("no original or an expired link reports missing, never saves", async () => {
  await withFetch(() => json(200, { result_url: null }), async () => {
    assert.equal(await downloadGenerationResult("g1", "a.png"), "missing");
  });
  await withFetch((url) => (url.startsWith("/api/") ? json(200, { result_url: "https://storage.test/x.png?token=old" }) : json(400, { error: "InvalidJWT" })), async (calls) => {
    assert.equal(await downloadGenerationResult("g1", "a.png"), "missing");
    assert.equal(calls.length, 2);
  });
});

test("server and network errors report failed", async () => {
  await withFetch(() => json(500, {}), async () => {
    assert.equal(await downloadGenerationResult("g1", "a.png"), "failed");
  });
  await withFetch(() => { throw new TypeError("offline"); }, async () => {
    assert.equal(await downloadGenerationResult("g1", "a.png"), "failed");
  });
  // A non-image body that cannot be redrawn is not saved.
  await withFetch((url) => (url.startsWith("/api/") ? json(200, { result_url: "https://storage.test/x.png" }) : new Response("<html>", { status: 200, headers: { "content-type": "text/html" } })), async () => {
    assert.equal(await downloadGenerationResult("g1", "a.png"), "failed");
  });
});
