/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");
process.chdir(path.resolve(__dirname, ".."));
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.resolve(name.slice(2)) : name, ...args);
};
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);

const { NextRequest } = require("next/server");
const { POST: prepare } = require("../app/api/payments/inicis/prepare/route.ts");
const { POST: orders } = require("../app/api/payments/orders/route.ts");
const { reviewApprovalUrl } = require("../lib/payments/inicis-review.ts");
const { SUBSCRIPTION_PLANS } = require("../lib/payments/plans.ts");

test("new payment orders and Inicis preparation remain disabled when called directly", async () => {
  for (const [handler, route] of [[orders, "orders"], [prepare, "inicis/prepare"]]) {
    for (const body of ["not json", JSON.stringify({ planId: "basic", amount: 1 })]) {
      const request = new NextRequest(`https://example.com/api/payments/${route}`, { method: "POST", body });
      const response = await handler(request);
      assert.equal(response.status, 503);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal((await response.json()).code, "PAYMENTS_DISABLED");
    }
  }
});

test("existing Inicis approval host allowlist remains unchanged", () => {
  assert.equal(reviewApprovalUrl("fc"), "https://fcpaypro.inicis.com/payment/v1/rest/payAppl.ini");
  assert.equal(reviewApprovalUrl("attacker.example/"), null);
});

test("planned subscription prices and uses remain unchanged", () => {
  assert.deepEqual(SUBSCRIPTION_PLANS.map(({ id, amount, uses }) => [id, amount, uses]), [
    ["basic", 170000, 50], ["pro", 320000, 200], ["premium", 500000, 312],
  ]);
});
