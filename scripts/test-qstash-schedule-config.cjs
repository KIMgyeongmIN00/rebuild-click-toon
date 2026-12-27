/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const test = require("node:test");
const path = require("node:path");

test("schedule previews keep reap as the default and require explicit opt-in for publish", () => {
  const preview = (...args) => JSON.parse(execFileSync(process.execPath,
    [path.join(__dirname, "qstash-schedules.mjs"), "--dry-run", ...args],
    { env: { APP_URL: "http://127.0.0.1:1059/" }, encoding: "utf8" }));
  const reap = preview();
  const publish = preview("--publish");
  assert.equal(reap.scheduleId, "reap-stuck-generations");
  assert.equal(reap.cron, "*/10 * * * *");
  assert.equal(reap.destination, "http://127.0.0.1:1059/api/jobs/reap");
  assert.notEqual(publish.scheduleId, reap.scheduleId);
  assert.equal(publish.cron, "*/5 * * * *");
  assert.equal(publish.destination, "http://127.0.0.1:1059/api/jobs/publish");
  assert.equal(publish.method, "POST");
  assert.deepEqual(publish, preview("--publish"));
});
