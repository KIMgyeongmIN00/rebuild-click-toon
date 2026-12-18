import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { QSTASH_FAILED_PATH, qstashConfigured, verifyQstashRequest } from "@/lib/jobs/qstash";
import { logFailure } from "@/lib/server/log";
import { serverSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Only the ids are read. The callback's headers, source body and response are not stored or logged.
const bodySchema = z.object({
  sourceMessageId: z.string().min(1).max(200),
  dlqId: z.string().min(1).max(200).optional(),
});

/**
 * QStash failure callback for a generation message the queue gave up on (0023). It records
 * the message id once and ends that job's delivery window, so the publisher and the reaper
 * look at the job again. It never fails or refunds a job. An id that matches no published
 * message is kept for reconciliation.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("upstash-signature");
  const origin = process.env.APP_URL ?? req.nextUrl.origin;
  const verified = !!signature && qstashConfigured() && await verifyQstashRequest({
    signature, body: rawBody, url: `${origin}${QSTASH_FAILED_PATH}`,
  });
  if (!verified) return NextResponse.json({ error: "invalid signature" }, { status: 401 });

  let report: z.infer<typeof bodySchema>;
  try {
    report = bodySchema.parse(JSON.parse(rawBody));
  } catch {
    // A signed but unreadable callback cannot succeed on retry.
    console.error("[jobs failed] malformed callback");
    return NextResponse.json({ error: "invalid body" }, { status: 200 });
  }
  const { data, error } = await serverSupabase().rpc("record_generation_delivery_failure", {
    p_message_id: report.sourceMessageId, p_dlq_id: report.dlqId ?? null,
  });
  if (error) {
    logFailure("jobs/failed record", error);
    return NextResponse.json({ error: "not recorded" }, { status: 500 });
  }
  if (data === "unknown") console.warn("[jobs failed] delivery failure for an unknown message");
  return NextResponse.json({ ok: true, outcome: data });
}
