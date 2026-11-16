#!/usr/bin/env node
// Creates or updates the QStash schedule that replaces the Trigger.dev
// "reap-stuck-generations" task: every 10 minutes QStash POSTs a signed
// request to APP_URL/api/jobs/reap.
//
//   APP_URL=https://app.clicktoon.site QSTASH_TOKEN=... node scripts/qstash-schedules.mjs
//   QSTASH_DEV=true APP_URL=http://localhost:1059 node scripts/qstash-schedules.mjs   # local dev server
//
// Re-running updates the same schedule (fixed scheduleId); it never adds a second one.
import { Client } from "@upstash/qstash";

const SCHEDULE_ID = "reap-stuck-generations";
const CRON = "*/10 * * * *";

const appUrl = process.env.APP_URL?.replace(/\/+$/, "");
if (!appUrl || !/^https?:\/\//.test(appUrl)) {
  console.error("APP_URL must be set to the app's public origin, e.g. https://app.clicktoon.site");
  process.exit(1);
}
if (!process.env.QSTASH_TOKEN && process.env.QSTASH_DEV !== "true") {
  console.error("QSTASH_TOKEN is required (or QSTASH_DEV=true for the local dev server).");
  process.exit(1);
}

const destination = `${appUrl}/api/jobs/reap`;
const client = new Client();
const { scheduleId } = await client.schedules.create({
  scheduleId: SCHEDULE_ID,
  destination,
  cron: CRON,
  method: "POST",
  body: "{}",
  headers: { "Content-Type": "application/json" },
  // The next run comes in 10 minutes anyway; one retry covers a blip.
  retries: 1,
});
console.log(`Schedule ${scheduleId}: ${CRON} -> POST ${destination}`);
