import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { publishPoseExampleJob, QSTASH_POSE_EXAMPLE_PATH, qstashConfigured, verifyQstashRequest } from "@/lib/jobs/qstash";
import { dispatchPoseExampleJobs, poseExampleIndexConfig, processPoseExampleJob, type PoseExampleOutcome } from "@/lib/rag/pose-example-index";
import { logFailure } from "@/lib/server/log";
import { serverSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ jobId: z.string().uuid() }).strict();
const CHAIN_AFTER = new Set<PoseExampleOutcome["outcome"]>(["indexed", "stale", "skipped", "failed", "retry", "exhausted"]);

/**
 * QStash delivery of one pose example job (lib/rag/pose-example-index.ts), the pose half of a
 * finished work's automatic indexing. Same rules as /api/jobs/index: signature first, no QStash
 * retries (the job row owns attempts), always 2xx after a valid signature, and nothing here changes
 * a generation, its credits or its refund.
 */
export async function POST(req: NextRequest) {
  if (!qstashConfigured()) return NextResponse.json({ error: "QStash가 설정되지 않았습니다." }, { status: 503 });
  const rawBody = await req.text();
  const origin = process.env.APP_URL ?? req.nextUrl.origin;
  const verified = await verifyQstashRequest({
    signature: req.headers.get("upstash-signature"), body: rawBody, url: `${origin}${QSTASH_POSE_EXAMPLE_PATH}`,
  });
  if (!verified) return NextResponse.json({ error: "invalid signature" }, { status: 401 });

  let jobId: string;
  try {
    jobId = bodySchema.parse(JSON.parse(rawBody)).jobId;
  } catch {
    console.error("[jobs pose-example] malformed message");
    return NextResponse.json({ error: "invalid body" }, { status: 200 });
  }

  const config = poseExampleIndexConfig();
  if (!config.enabled) return NextResponse.json({ ok: true, skipped: "disabled" });

  const sb = serverSupabase();
  let result: PoseExampleOutcome;
  try {
    result = await processPoseExampleJob(jobId, { sb, config });
  } catch (error) {
    logFailure("jobs pose-example claim failed", error, { jobId });
    return NextResponse.json({ ok: false });
  }
  console.info("[jobs pose-example]", { jobId, ...result });
  if (CHAIN_AFTER.has(result.outcome)) {
    after(() => dispatchPoseExampleJobs({ sb, config, publish: (id, stamp) => publishPoseExampleJob(origin, id, stamp) }));
  }
  return NextResponse.json({ ok: true, outcome: result.outcome });
}
