import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { publishVisualIndexJob, QSTASH_INDEX_PATH, qstashConfigured, verifyQstashRequest } from "@/lib/jobs/qstash";
import { processVisualIndexJob, type IndexOutcome } from "@/lib/rag/index-job";
import { autoIndexConfig, dispatchVisualIndexJobs } from "@/lib/rag/index-queue";
import { logFailure } from "@/lib/server/log";
import { serverSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ jobId: z.string().uuid() }).strict();
// Outcomes after which another job may be due right away.
const CHAIN_AFTER = new Set<IndexOutcome["outcome"]>(["indexed", "stale", "skipped", "failed", "retry", "exhausted"]);

/**
 * QStash delivery of one visual index job (lib/rag/index-job.ts). Published by the reaper and
 * by the previous job, without QStash retries: the job row owns attempts and backoff. Always
 * answers 2xx after a valid signature, so a failure here never repeats a paid call through QStash.
 * Nothing here changes a generation, its credits or its refund.
 */
export async function POST(req: NextRequest) {
  if (!qstashConfigured()) return NextResponse.json({ error: "QStash가 설정되지 않았습니다." }, { status: 503 });
  const rawBody = await req.text();
  const origin = process.env.APP_URL ?? req.nextUrl.origin;
  const verified = await verifyQstashRequest({
    signature: req.headers.get("upstash-signature"), body: rawBody, url: `${origin}${QSTASH_INDEX_PATH}`,
  });
  if (!verified) return NextResponse.json({ error: "invalid signature" }, { status: 401 });

  let jobId: string;
  try {
    jobId = bodySchema.parse(JSON.parse(rawBody)).jobId;
  } catch {
    console.error("[jobs index] malformed message");
    return NextResponse.json({ error: "invalid body" }, { status: 200 });
  }

  const config = autoIndexConfig();
  // Turned off: leave the job pending. It is published again once the switch is back on.
  if (!config.enabled) return NextResponse.json({ ok: true, skipped: "disabled" });

  const sb = serverSupabase();
  let result: IndexOutcome;
  try {
    result = await processVisualIndexJob(jobId, { sb, config });
  } catch (error) {
    // Claim RPC failure: the job stays due and the reaper publishes it again.
    logFailure("jobs index claim failed", error, { jobId });
    return NextResponse.json({ ok: false });
  }
  console.info("[jobs index]", { jobId, ...result });
  if (CHAIN_AFTER.has(result.outcome)) {
    after(() => dispatchVisualIndexJobs({ sb, config, publish: (id, stamp) => publishVisualIndexJob(origin, id, stamp) }));
  }
  return NextResponse.json({ ok: true, outcome: result.outcome });
}
