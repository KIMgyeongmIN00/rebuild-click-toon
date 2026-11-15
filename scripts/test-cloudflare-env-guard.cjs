/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { sanitize, check } = require("./cloudflare-env-guard.cjs");

test("rejects missing and unsanitized modules and removes all fallback values", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "clicktoon-env-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "next-env.mjs");
  assert.throws(() => check(file));
  fs.writeFileSync(file, 'export const production = {"SECRET":"fake-secret"};\n');
  assert.throws(() => check(file));
  sanitize(file);
  assert.doesNotThrow(() => check(file));
  assert.doesNotMatch(fs.readFileSync(file, "utf8"), /fake-secret/);
  fs.appendFileSync(file, "// unexpected change\n");
  assert.throws(() => check(file));
});
