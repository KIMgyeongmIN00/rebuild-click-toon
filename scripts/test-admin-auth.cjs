/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const esbuild = require("esbuild");
const Module = require("module");
const result = esbuild.buildSync({ entryPoints: ["lib/auth/admin.ts"], bundle: true, platform: "node", format: "cjs", write: false });
const mod = new Module(process.cwd() + "/admin-test.cjs");
mod.filename = process.cwd() + "/admin-test.cjs";
mod._compile(result.outputFiles[0].text, mod.filename);
const { isAdmin } = mod.exports;

test("only server-controlled exact admin role grants access", () => {
  assert.equal(isAdmin(null), false);
  assert.equal(isAdmin({ user_metadata: { role: "clicktoon_admin" } }), false);
  assert.equal(isAdmin({ app_metadata: { role: "admin" } }), false);
  assert.equal(isAdmin({ app_metadata: { role: "clicktoon_admin" } }), true);
});
