import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { isDemoMode } from "@/lib/demo";
import { demoQueue } from "@/lib/jobs/demo";
import { stubQueue } from "@/lib/jobs/stub";
import { makeTriggerQueue } from "@/lib/jobs/trigger";
import { makeQstashQueue, qstashConfigured } from "@/lib/jobs/qstash";
import { MAX_FIGURES } from "@/types/pose";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 입력은 서버에 보관된 원본만 사용한다. 클라이언트가 포즈나 프롬프트를 변경할 수 없다.
const requestSchema = z.strictObject({
  idempotencyKey: z.string().min(1).max(128),
});

const errors: Record<string, { status: number; message: string }> = {
  RETRY_NOT_FOUND: { status: 404, message: "작업을 찾을 수 없습니다." },
  RETRY_SOURCE_NOT_DONE: { status: 409, message: "완료된 작업만 품질 재시도할 수 있습니다." },
  RETRY_LIMIT_REACHED: { status: 409, message: "이 작업의 품질 재시도 횟수를 모두 사용했습니다." },
  RETRY_INPUT_CHANGED: { status: 409, message: "원본 캐릭터 정보가 변경되어 동일한 요청으로 재시도할 수 없습니다." },
  RETRY_SNAPSHOT_UNAVAILABLE: { status: 409, message: "원본 입력을 확인할 수 없어 재시도할 수 없습니다." },
  GENERATION_IN_PROGRESS: { status: 409, message: "이미 생성 중인 작업이 있습니다. 완료된 후 다시 시도해 주세요." },
  IDEMPOTENCY_TARGET_DELETED: { status: 409, message: "이전 요청의 작업이 삭제되었습니다. 새로운 요청으로 다시 시도해 주세요." },
  IDEMPOTENCY_KEY_CONFLICT: { status: 409, message: "다른 작업에 사용한 요청 식별자입니다. 새로운 요청으로 다시 시도해 주세요." },
};

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });

    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success)
      return NextResponse.json({ error: "작업을 찾을 수 없습니다." }, { status: 404 });
    const parsed = requestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success)
      return NextResponse.json({ error: "유효한 요청 식별자가 필요합니다." }, { status: 400 });

    const demo = await isDemoMode();
    if (!demo && process.env.NODE_ENV === "production" && !qstashConfigured() && !process.env.TRIGGER_SECRET_KEY?.trim())
      return NextResponse.json({ error: "AI 생성 서비스가 일시적으로 준비되지 않았습니다.", code: "GENERATION_UNAVAILABLE" }, { status: 503 });

    const sb = serverSupabase();
    const source = await sb.from("generations").select("pose").eq("id", id).eq("owner", user.id).maybeSingle();
    if (source.error) throw source.error;
    if (Array.isArray(source.data?.pose?.figures) && source.data.pose.figures.length > MAX_FIGURES)
      return NextResponse.json({ error: `인물은 최대 ${MAX_FIGURES}명까지 지원합니다.` }, { status: 400 });
    const { data, error } = await sb.rpc("enqueue_quality_retry", {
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
      const queue = demo ? demoQueue : qstashConfigured()
        ? makeQstashQueue(origin)
        : process.env.TRIGGER_SECRET_KEY
          ? makeTriggerQueue(origin)
          : stubQueue;
      await queue.enqueue({ generationId });
    }
    return NextResponse.json({ generationId, status: job.data.status }, { status: 202 });
  } catch (e) {
    console.error("[generations/:id/retry]", e);
    return NextResponse.json({ error: "내부 오류가 발생했습니다." }, { status: 500 });
  }
}
