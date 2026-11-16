import { after, NextRequest, NextResponse } from "next/server";
import { trackGenerationOutcome } from "@/lib/analytics/generation";
import { verifySignature } from "@/lib/crypto/hmac";
import { serverSupabase } from "@/lib/supabase/server";
import { QSTASH_REAP_PATH, qstashConfigured, verifyQstashRequest } from "@/lib/jobs/qstash";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 각 워커 시도는 최대 60분(Trigger.dev) 또는 15분(QStash), 최대 2회다. 여유 시간을 더해 고아 작업을 정리한다.
// (워커 사망·TIMED_OUT 등 콜백 없는 유실 대비 — SDD D5 / 사용자 #8)
// QStash 스케줄(scripts/qstash-schedules.mjs)이 QStash 서명으로 호출한다.
// 이전 Trigger.dev 스케줄 task의 HMAC 서명 호출도 계속 받는다.
const MAX_SKEW_MS = 5 * 60 * 1000;
// 큐 대기가 무제한으로 길어지면 이 시간만으로 실제 실행 여부를 보장할 수 없다.
const STUCK_MINUTES = 150;

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const qstashSignature = req.headers.get("upstash-signature");
    if (qstashSignature) {
      const origin = process.env.APP_URL ?? req.nextUrl.origin;
      const verified = qstashConfigured() && await verifyQstashRequest({
        signature: qstashSignature,
        body: rawBody,
        url: `${origin}${QSTASH_REAP_PATH}`,
      });
      if (!verified) return NextResponse.json({ error: "invalid signature" }, { status: 401 });
    } else {
      const secret = process.env.WORKER_CALLBACK_SECRET;
      if (!secret)
        return NextResponse.json(
          { error: "WORKER_CALLBACK_SECRET가 설정되지 않았습니다." },
          { status: 500 },
        );

      const signature = req.headers.get("x-signature") ?? "";
      const role = req.headers.get("x-worker-role") ?? "";
      const ts = req.headers.get("x-timestamp") ?? "";

      if (role !== "worker")
        return NextResponse.json({ error: "forbidden role" }, { status: 403 });
      const tsNum = Number(ts);
      if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > MAX_SKEW_MS)
        return NextResponse.json(
          { error: "stale or invalid timestamp" },
          { status: 401 },
        );
      if (!verifySignature(secret, ts, rawBody, signature, "reap"))
        return NextResponse.json({ error: "invalid signature" }, { status: 401 });
    }

    const cutoff = new Date(
      Date.now() - STUCK_MINUTES * 60 * 1000,
    ).toISOString();
    const sb = serverSupabase();
    const { data, error } = await sb
      .from("generations")
      .update({
        status: "failed",
        error_message: "시간 초과 — 워커 응답 없음 (backstop reaper)",
        updated_at: new Date().toISOString(),
      })
      .in("status", ["queued", "processing"])
      .lt("updated_at", cutoff)
      .is("result_path", null) // 결과가 이미 있으면(=완료) reap 금지 (안전 가드)
      .select("id,owner,kind,provider,created_at,updated_at");
    if (error) throw error;
    // reaped 건 예약 크레딧 환불 (멱등; 차감 없었으면 no-op).
    const ids = (data ?? []).map((r) => r.id as string);
    for (const id of ids) {
      await sb.rpc("credit_refund", { p_generation: id });
    }
    after(async () => {
      for (let index = 0; index < (data ?? []).length; index += 10) {
        await Promise.all(data!.slice(index, index + 10).map((row) =>
          trackGenerationOutcome(row, "failed", false, "timeout")));
      }
    });
    return NextResponse.json({ reaped: ids.length });
  } catch (e) {
    console.error("[jobs/reap]", e);
    return NextResponse.json(
      { error: "내부 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}
