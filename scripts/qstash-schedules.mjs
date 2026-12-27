#!/usr/bin/env node
// Creates or updates the QStash schedule for the
// "reap-stuck-generations" task: every 10 minutes QStash POSTs a signed
// request to APP_URL/api/jobs/reap. Pass --publish for the separate five-minute
// publication and recovery schedule. --dry-run prints the plan without a token or network.
//
//   APP_URL=https://app.clicktoon.site QSTASH_TOKEN=... node scripts/qstash-schedules.mjs
//   QSTASH_DEV=true APP_URL=http://localhost:1059 node scripts/qstash-schedules.mjs   # local dev server
//
// Re-running updates the same schedule (fixed scheduleId); it never adds a second one.
import { Client } from "@upstash/qstash";

const flags = process.argv.slice(2);
if (flags.some((flag) => !["--publish", "--dry-run"].includes(flag))) {
  throw new Error("Use --publish and/or --dry-run");
}
const publish = flags.includes("--publish");
const SCHEDULE_ID = publish ? "publish-pending-generations" : "reap-stuck-generations";
// The free QStash plan stops at 1,000 messages a day, generations included: every minute would be
// 1,440. Five minutes plus the reaper is 432. A job never sent is reaped at 20 minutes.
const CRON = publish ? "*/5 * * * *" : "*/10 * * * *";

const appUrl = process.env.APP_URL?.replace(/\/+$/, "");
if (!appUrl || !/^https?:\/\//.test(appUrl)) {
  console.error("APP_URL must be set to the app's public origin, e.g. https://app.clicktoon.site");
  process.exit(1);
}
const origin = new URL(appUrl);
if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
  throw new Error("APP_URL must be an origin without credentials");
}
const destination = `${origin.origin}/api/jobs/${publish ? "publish" : "reap"}`;
const schedule = {
  scheduleId: SCHEDULE_ID,
  destination,
  cron: CRON,
  method: "POST",
  body: "{}",
  headers: { "Content-Type": "application/json" },
  // The fixed schedule runs again even after retry exhaustion.
  retries: 1,
};
if (flags.includes("--dry-run")) {
  console.log(JSON.stringify(schedule));
  process.exit(0);
}
if (!process.env.QSTASH_TOKEN && process.env.QSTASH_DEV !== "true") {
  console.error("QSTASH_TOKEN is required (or QSTASH_DEV=true for the local dev server).");
  process.exit(1);
}

const { scheduleId } = await new Client().schedules.create(schedule);
console.log(`Schedule ${scheduleId}: ${CRON} -> POST ${destination}`);
