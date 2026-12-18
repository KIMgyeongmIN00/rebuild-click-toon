import { NextRequest, NextResponse } from "next/server";
import { recoverStalledExecutions } from "@/lib/jobs/leased-run";
import { publishDueGenerations } from "@/lib/jobs/publish";
import { executionLeaseEnabled, outboxPublishEnabled, QSTASH_PUBLISH_PATH, qstashConfigured, verifyQstashRequest } from "@/lib/jobs/qstash";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Periodic publisher (0023), called by a signed QStash schedule. It publishes accepted jobs
 * that were never sent or whose delivery window ended, and settles executions whose lease
 * ended (completes a stored result, fails an unknown provider outcome). It sends no paid
 * request itself. With the switches off it does nothing and answers 200.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("upstash-signature");
  const origin = process.env.APP_URL ?? req.nextUrl.origin;
  const verified = !!signature && qstashConfigured() && await verifyQstashRequest({
    signature, body: rawBody, url: `${origin}${QSTASH_PUBLISH_PATH}`,
  });
  if (!verified) return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  if (!executionLeaseEnabled()) return NextResponse.json({ ok: true, skipped: "disabled" });

  let failed = false;
  let recovery = null;
  let publish = null;
  // Independent halves: a failing sweep must not stop publishing, and the reverse.
  try {
    recovery = await recoverStalledExecutions();
    failed ||= recovery.failures > 0;
  } catch (error) {
    failed = true;
    logFailure("jobs/publish recovery", error);
  }
  if (outboxPublishEnabled()) {
    try {
      publish = await publishDueGenerations(origin, { limit: 10 });
    } catch (error) {
      failed = true;
      logFailure("jobs/publish outbox", error);
    }
  }
  // 5xx asks the schedule to call again; the work that did succeed is already recorded.
  return NextResponse.json({ ok: !failed, recovery, publish }, { status: failed ? 500 : 200 });
}
