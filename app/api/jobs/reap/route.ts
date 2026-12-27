import { after, NextRequest, NextResponse } from "next/server";
import { trackGenerationOutcome } from "@/lib/analytics/generation";
import { reapAccountObjects } from "@/lib/server/account-object-cleanup";
import { serverSupabase } from "@/lib/supabase/server";
import { publishPoseExampleJob, publishVisualIndexJob, QSTASH_REAP_PATH, qstashConfigured, verifyQstashRequest } from "@/lib/jobs/qstash";
import { dispatchVisualIndexJobs } from "@/lib/rag/index-queue";
import { dispatchPoseExampleJobs } from "@/lib/rag/pose-example-index";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const qstashSignature = req.headers.get("upstash-signature");
    const origin = process.env.APP_URL ?? req.nextUrl.origin;
    const verified = !!qstashSignature && qstashConfigured() && await verifyQstashRequest({
      signature: qstashSignature,
      body: rawBody,
      url: `${origin}${QSTASH_REAP_PATH}`,
    });
    if (!verified) return NextResponse.json({ error: "invalid signature" }, { status: 401 });

    after(reapAccountObjects);
    // Automatic visual indexing rides on this schedule: publish due index jobs and refresh
    // vector visibility. Off unless RAG_AUTO_INDEX=true; independent of the generation reap below.
    after(() => dispatchVisualIndexJobs({
      sb: serverSupabase(), publish: (jobId, stamp) => publishVisualIndexJob(origin, jobId, stamp),
    }));
    // The pose half of the same works: its own jobs, publishes and failures (0020).
    after(() => dispatchPoseExampleJobs({
      sb: serverSupabase(), publish: (jobId, stamp) => publishPoseExampleJob(origin, jobId, stamp),
    }));

    const sb = serverSupabase();
    // 0022 selects at most 40 jobs and rechecks the deadline under the row lock.
    // A broken ledger must not roll back the rest of the batch.
    const { data: candidates, error } = await sb.rpc("generation_reap_candidates");
    if (error) throw error;
    const pending: { id: string }[] = candidates ?? [];
    const data: unknown[] = [];
    let failures = 0;
    for (let i = 0; i < pending.length; i += 8) {
      const results = await Promise.allSettled(pending.slice(i, i + 8).map(async ({ id }) => {
        const result = await sb.rpc("fail_generation_atomic", {
          p_generation: id, p_message: null, p_reap: true,
        });
        if (result.error) throw result.error;
        return result.data ?? [];
      }));
      for (const result of results) {
        if (result.status === "fulfilled") data.push(...result.value);
        else failures += 1;
      }
    }
    after(async () => {
      for (let index = 0; index < data.length; index += 10) {
        await Promise.all(data.slice(index, index + 10).map((row) =>
          trackGenerationOutcome(row, "failed", false, "timeout")));
      }
    });
    // Reaching the reaper means the queue or a run died without ending the job itself.
    if (data.length) logFailure("jobs/reap stuck jobs", new Error("GENERATION_STUCK"), { reaped: data.length });
    if (failures) throw new Error("GENERATION_REAP_INCOMPLETE");
    return NextResponse.json({ reaped: data.length });
  } catch (e) {
    logFailure("jobs/reap", e);
    return NextResponse.json(
      { error: "내부 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}
