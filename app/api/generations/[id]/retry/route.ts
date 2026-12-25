import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { getSessionUser } from "@/lib/supabase/session";
import { isDemoMode } from "@/lib/demo";
import { demoQueue } from "@/lib/jobs/demo";
import { makeQstashQueue, qstashConfigured } from "@/lib/jobs/qstash";
import { MAX_FIGURES } from "@/types/pose";
import { FRIENDLY, figureLimitMessage } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 입력은 서버에 보관된 원본만 사용한다. 클라이언트가 포즈나 프롬프트를 변경할 수 없다.
const requestSchema = z.strictObject({
  idempotencyKey: z.string().min(1).max(128),
});

const errors: Record<string, { status: number; message: string }> = {
  RETRY_NOT_FOUND: { status: 404, message: FRIENDLY.notFound },
  RETRY_SOURCE_NOT_DONE: { status: 409, message: FRIENDLY.retryNotReady },
  RETRY_LIMIT_REACHED: { status: 409, message: FRIENDLY.retryLimit },
  RETRY_INPUT_CHANGED: { status: 409, message: FRIENDLY.retryChanged },
  RETRY_SNAPSHOT_UNAVAILABLE: { status: 409, message: FRIENDLY.retryChanged },
  GENERATION_IN_PROGRESS: { status: 409, message: FRIENDLY.inProgress },
  IDEMPOTENCY_TARGET_DELETED: { status: 409, message: FRIENDLY.retryChanged },
  IDEMPOTENCY_KEY_CONFLICT: { status: 409, message: FRIENDLY.retryChanged },
};

// Outbox publishing (0023): on only with GENERATION_EXECUTION_LEASE and GENERATION_OUTBOX_PUBLISH.
const outboxPublish = () => process.env.GENERATION_EXECUTION_LEASE === "true" && process.env.GENERATION_OUTBOX_PUBLISH === "true";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: FRIENDLY.login }, { status: 401 });
    if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });

    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success)
      return NextResponse.json({ error: FRIENDLY.notFound }, { status: 404 });
    const parsed = requestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success)
      return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });

    const demo = await isDemoMode();
    // QStash is the only job queue; without it nothing would ever run the job.
    if (!demo && !qstashConfigured())
      return NextResponse.json({ error: FRIENDLY.unavailable, code: "GENERATION_UNAVAILABLE" }, { status: 503 });

    const sb = serverSupabase();
    const source = await sb.from("generations").select("pose").eq("id", id).eq("owner", user.id).maybeSingle();
    if (source.error) throw source.error;
    if (Array.isArray(source.data?.pose?.figures) && source.data.pose.figures.length > MAX_FIGURES)
      return NextResponse.json({ error: figureLimitMessage(MAX_FIGURES) }, { status: 400 });
    const outbox = outboxPublish();
    const { data, error } = outbox
      ? await sb.rpc("enqueue_quality_retry_for_publish", {
        p_owner: user.id, p_generation_id: id, p_idempotency_key: parsed.data.idempotencyKey, p_demo: demo,
      })
      : await sb.rpc("enqueue_quality_retry", {
        p_owner: user.id,
        p_generation_id: id,
        p_idempotency_key: parsed.data.idempotencyKey,
      });
    if (error) {
      const code = Object.keys(errors).find((key) => error.message.includes(key));
      if (code) return NextResponse.json({ error: errors[code].message, code }, { status: errors[code].status });
      throw error;
    }

    const generationId = data as string;
    // 같은 키로 재전송하면 기존 작업을 얻는다. queued 작업만 다시 디스패치하여
    // 일시적인 전송 실패에서 복구한다. 큐 자체도 generationId로 멱등 처리한다.
    const job = await sb.from("generations").select("status").eq("id", generationId).eq("owner", user.id).single();
    if (job.error) throw job.error;
    if (job.data.status === "queued") {
      const origin = process.env.APP_URL ?? req.nextUrl.origin;
      if (outbox && !demo) {
        // Leased in the database, so a repeated request cannot publish the same job twice.
        const { publishAcceptedGeneration } = await import("@/lib/jobs/publish");
        await publishAcceptedGeneration(origin, generationId);
      } else {
        const queue = demo ? demoQueue : makeQstashQueue(origin);
        await queue.enqueue({ generationId });
      }
    }
    return NextResponse.json({ generationId, status: job.data.status }, { status: 202 });
  } catch (e) {
    logFailure("generations/:id/retry", e);
    return NextResponse.json({ error: FRIENDLY.internal }, { status: 500 });
  }
}
