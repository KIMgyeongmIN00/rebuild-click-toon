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

// QStash 작업 시도는 최대 15분, 최대 2회다. 여유 시간을 더해 고아 작업을 정리한다.
// (워커 사망·타임아웃 등 결과 없는 유실 대비 — SDD D5 / 사용자 #8)
// QStash 스케줄(scripts/qstash-schedules.mjs)이 QStash 서명으로만 호출한다.
// 큐 대기가 무제한으로 길어지면 이 시간만으로 실제 실행 여부를 보장할 수 없다.
const STUCK_MINUTES = 150;
// A job is claimed (queued -> processing) as soon as QStash delivers it, which
// takes seconds, and a failed first delivery is retried within about a minute.
// A job still queued after this was never delivered (e.g. the publish after the
// DB commit failed), so nothing will ever run it.
const NEVER_STARTED_MINUTES = 20;

const REAPS = [
  { statuses: ["queued"], minutes: NEVER_STARTED_MINUTES, message: "시간 초과 — 작업이 시작되지 않음 (backstop reaper)" },
  { statuses: ["queued", "processing"], minutes: STUCK_MINUTES, message: "시간 초과 — 워커 응답 없음 (backstop reaper)" },
] as const;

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
    const data: { id: string; owner: string; kind: string; provider: string; created_at: string; updated_at: string }[] = [];
    for (const reap of REAPS) {
      const cutoff = new Date(Date.now() - reap.minutes * 60 * 1000).toISOString();
      const { data: rows, error } = await sb
        .from("generations")
        .update({ status: "failed", error_message: reap.message, updated_at: new Date().toISOString() })
        .in("status", [...reap.statuses])
        .lt("updated_at", cutoff)
        .is("result_path", null) // 결과가 이미 있으면(=완료) reap 금지 (안전 가드)
        .select("id,owner,kind,provider,created_at,updated_at");
      if (error) throw error;
      data.push(...(rows ?? []));
    }
    // reaped 건 예약 크레딧 환불 (멱등; 차감 없었으면 no-op).
    const ids = data.map((r) => r.id);
    for (const id of ids) {
      await sb.rpc("credit_refund", { p_generation: id });
    }
    after(async () => {
      for (let index = 0; index < data.length; index += 10) {
        await Promise.all(data.slice(index, index + 10).map((row) =>
          trackGenerationOutcome(row, "failed", false, "timeout")));
      }
    });
    return NextResponse.json({ reaped: ids.length });
  } catch (e) {
    logFailure("jobs/reap", e);
    return NextResponse.json(
      { error: "내부 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}
