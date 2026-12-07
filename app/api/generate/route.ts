import { after, NextRequest, NextResponse } from "next/server";
import { trackServer } from "@/lib/analytics/server";
import { nanoid } from "nanoid";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { removeImages, uploadImage } from "@/lib/storage/images";
import { getSessionUser } from "@/lib/supabase/session";
import { adapters } from "@/lib/providers";
import { isActiveProvider, type Provider } from "@/lib/providers/types";
import { figureLayoutSchema, MAX_FIGURES, parsePoseState } from "@/types/pose";
import {
  characterIdsFromPose,
  unassignedFigureIds,
} from "@/lib/generation/figures";
import { dataUrlToBuffer } from "@/lib/utils";
import { dispatchGeneration } from "@/lib/jobs/dispatch";
import { makeQstashQueue, qstashConfigured } from "@/lib/jobs/qstash";
import { demoQueue } from "@/lib/jobs/demo";
import { isDemoMode } from "@/lib/demo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30; // 시연 모드 after() 백그라운드 작업(지연+업로드) 여유

const RENDER_BUCKET = "renders";

const layoutSchema = z.array(figureLayoutSchema).optional();

// 비동기 enqueue. 로그인과 캐릭터 소유권 확인 후 DB가 플랜별 크레딧을 차감한다.
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });

    const body = await req.json();
    const provider = String(body.provider ?? "") as Provider;
    const poseRenderDataUrl = String(body.poseRenderDataUrl ?? "");
    const extraPrompt =
      typeof body.extraPrompt === "string" && body.extraPrompt.trim()
        ? body.extraPrompt
        : null;
    if (Array.isArray(body.pose?.figures) && body.pose.figures.length > MAX_FIGURES) {
      return NextResponse.json({ error: `한 장면에는 최대 ${MAX_FIGURES}명까지 사용할 수 있습니다.` }, { status: 400 });
    }
    const pose = parsePoseState(body.pose);
    // 캡처 시점 마네킹들의 화면 위치 — 프롬프트에서 마네킹↔캐릭터를 잇는 근거.
    const layout = layoutSchema.parse(body.layout) ?? null;
    const idempotencyKey =
      typeof body.idempotencyKey === "string" && body.idempotencyKey
        ? body.idempotencyKey
        : nanoid(16);

    // 등장인물은 장면(pose.figures)이 단일 진실 공급원이다.
    const missing = unassignedFigureIds(pose);
    if (missing.length)
      return NextResponse.json(
        { error: "캐릭터가 배정되지 않은 피규어가 있습니다." },
        { status: 400 },
      );
    const characterIds = characterIdsFromPose(pose);
    if (!characterIds.length)
      return NextResponse.json(
        { error: "장면에 캐릭터가 없습니다." },
        { status: 400 },
      );

    if (!isActiveProvider(provider) || !adapters[provider])
      return NextResponse.json(
        { error: "지원하지 않는 AI 모델입니다." },
        { status: 400 },
      );
    if (!poseRenderDataUrl.startsWith("data:"))
      return NextResponse.json(
        { error: "poseRenderDataUrl must be a data URL" },
        { status: 400 },
      );

    const sb = serverSupabase();
    const demo = await isDemoMode();
    // QStash is the only job queue; without it nothing would ever run the job.
    if (!demo && !qstashConfigured())
      return NextResponse.json({ error: "AI 생성 서비스가 일시적으로 준비되지 않았습니다.", code: "GENERATION_UNAVAILABLE" }, { status: 503 });

    // 등장인물 전원이 본인 캐릭터인지 확인 — 한 명이라도 아니면 거절.
    const charRes = await sb
      .from("characters")
      .select("id,owner")
      .is("deleted_at", null)
      .in("id", characterIds);
    if (charRes.error) throw charRes.error;
    const owned = new Set(
      (charRes.data ?? [])
        .filter((c) => c.owner === user.id)
        .map((c) => c.id as string),
    );
    if (characterIds.some((id) => !owned.has(id)))
      return NextResponse.json(
        { error: "캐릭터를 찾을 수 없습니다." },
        { status: 404 },
      );

    // 대표 캐릭터 — 스토리지 경로 prefix와 갤러리 대표 이름에 쓰인다.
    const primaryId = characterIds[0];

    // 렌더 업로드
    const render = dataUrlToBuffer(poseRenderDataUrl);
    const renderExt =
      render.mime === "image/jpeg"
        ? "jpg"
        : render.mime === "image/webp"
          ? "webp"
          : "png";
    const renderPath = `${primaryId}/${nanoid(12)}.${renderExt}`;
    const rup = await uploadImage(RENDER_BUCKET, renderPath, render.buffer, {
      contentType: render.mime,
      upsert: false,
    });
    if (rup.error) throw rup.error;

    // 원자적 enqueue + 예약 차감 (잔액 부족 시 예외)
    const enq = await sb.rpc("enqueue_metered_generation", {
      p_character_id: primaryId,
      p_provider: provider,
      p_pose: pose,
      p_render_path: renderPath,
      p_extra_prompt: extraPrompt,
      p_idempotency_key: idempotencyKey,
      p_owner: user.id,
      p_kind: "pose",
      p_character_ids: characterIds,
      p_figure_layout: layout,
      // Only demo mode skips charging; plans (free/paid/admin) are decided in the DB.
      p_unlimited: demo,
    });
    // Only an explicit database rejection proves that this upload is unused.
    if (enq.error && /HOURLY_GENERATION_LIMIT|GENERATION_IN_PROGRESS|INSUFFICIENT_CREDITS|NO_WALLET|IDEMPOTENCY_KEY_CONFLICT|IDEMPOTENCY_TARGET_DELETED|INVALID_CHARACTER_OWNER/.test(enq.error.message)) {
      const cleanup = await removeImages(RENDER_BUCKET, [renderPath]);
      if (cleanup.error) console.error("[generate cleanup]", cleanup.error);
    }
    if (enq.error && /HOURLY_GENERATION_LIMIT/.test(enq.error.message)) {
      return NextResponse.json({ error: "시간당 새로운 AI 생성은 3회까지 가능합니다. 잠시 후 다시 시도해 주세요.", code: "HOURLY_GENERATION_LIMIT" }, { status: 429 });
    }
    if (enq.error && /GENERATION_IN_PROGRESS/.test(enq.error.message)) {
      return NextResponse.json({ error: "이미 생성 중인 작업이 있습니다. 완료된 후 다시 시도해 주세요.", code: "GENERATION_IN_PROGRESS" }, { status: 409 });
    }
    if (enq.error && /INSUFFICIENT_CREDITS|NO_WALLET/.test(enq.error.message)) {
      after(() => trackServer("quota_limit_reached", { kind: "pose" }, { userId: user.id, eventKey: nanoid(), isDemo: demo }));
      return NextResponse.json({ error: "지금은 생성할 수 없습니다. 무료 생성은 쓴 시점에서 24시간이 지나면 1회씩 다시 채워지고, 이용권은 남은 크레딧으로 생성합니다.", code: "QUOTA_EXCEEDED" }, { status: 402 });
    }
    if (enq.error) throw enq.error;
    const generationId = enq.data as string;
    // Concurrent requests can upload different files before the RPC returns the
    // same job. Only the path committed on that job belongs to the worker.
    const saved = await sb.from("generations").select("render_path")
      .eq("id", generationId).eq("owner", user.id).maybeSingle();
    if (saved.error) throw saved.error;
    if (!saved.data) throw new Error("Enqueued generation unavailable");
    if (saved.data.render_path !== renderPath) {
      // Cleanup is best-effort: the committed job must still be dispatched.
      try {
        const cleanup = await removeImages(RENDER_BUCKET, [renderPath]);
        if (cleanup.error) console.error("[generate cleanup]", cleanup.error);
      } catch (error) {
        console.error("[generate cleanup]", error);
      }
    }
    after(() => trackServer("generation_queued", { generation_id: generationId, kind: "pose", provider }, { userId: user.id, eventKey: generationId, isDemo: demo }));

    // 비동기 처리: 시연 모드 → 데모 큐(지정 이미지), 아니면 QStash
    const origin = process.env.APP_URL ?? req.nextUrl.origin;
    const queue = demo
      ? demoQueue
      : makeQstashQueue(origin);
    if (!await dispatchGeneration(queue, generationId, demo)) {
      return NextResponse.json({ error: "생성 작업을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.", code: "GENERATION_UNAVAILABLE" }, { status: 503 });
    }

    return NextResponse.json(
      { generationId, status: "queued" },
      { status: 202 },
    );
  } catch (e) {
    console.error("[generate enqueue]", e);
    return NextResponse.json(
      { error: "내부 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}
