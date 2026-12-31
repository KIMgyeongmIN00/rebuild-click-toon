import { after, NextRequest, NextResponse } from "next/server";
import { trackServer } from "@/lib/analytics/server";
import { nanoid } from "nanoid";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { removeImages, uploadImage } from "@/lib/storage/images";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { getSessionUser } from "@/lib/supabase/session";
import { adapters } from "@/lib/providers";
import { isActiveProvider, type Provider } from "@/lib/providers/types";
import { figureLayoutSchema, MAX_FIGURES, parsePoseState } from "@/types/pose";
import {
  characterIdsFromPose,
  unassignedFigureIds,
} from "@/lib/generation/figures";
import { dataUrlToBuffer } from "@/lib/utils";
import { followSourceSchema, recordFollow } from "@/lib/server/work-genre";
import { dispatchGeneration } from "@/lib/jobs/dispatch";
import { makeQstashQueue, qstashConfigured } from "@/lib/jobs/qstash";
import { demoQueue } from "@/lib/jobs/demo";
import { isDemoMode } from "@/lib/demo";
import { isPendingRef } from "@/lib/characters/concept-job";
import { drawingStylePaths } from "@/lib/generation/drawing-style";
import { FRIENDLY, figureLimitMessage } from "@/lib/ui/friendly-error";
import { sharedCharacters } from "@/lib/server/character-access";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30; // 시연 모드 after() 백그라운드 작업(지연+업로드) 여유

const RENDER_BUCKET = "renders";

const layoutSchema = z.array(figureLayoutSchema).optional();

// Outbox publishing (0023): on only with GENERATION_EXECUTION_LEASE and GENERATION_OUTBOX_PUBLISH.
const outboxPublish = () => process.env.GENERATION_EXECUTION_LEASE === "true" && process.env.GENERATION_OUTBOX_PUBLISH === "true";

// 비동기 enqueue. 로그인과 캐릭터 소유권 확인 후 DB가 플랜별 크레딧을 차감한다.
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: FRIENDLY.login }, { status: 401 });
    if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });

    const body = await req.json();
    const provider = String(body.provider ?? "") as Provider;
    const poseRenderDataUrl = String(body.poseRenderDataUrl ?? "");
    const extraPrompt =
      typeof body.extraPrompt === "string" && body.extraPrompt.trim()
        ? body.extraPrompt
        : null;
    if (Array.isArray(body.pose?.figures) && body.pose.figures.length > MAX_FIGURES) {
      return NextResponse.json({ error: figureLimitMessage(MAX_FIGURES) }, { status: 400 });
    }
    const pose = parsePoseState(body.pose);
    // 캡처 시점 마네킹들의 화면 위치 — 프롬프트에서 마네킹↔캐릭터를 잇는 근거.
    const layout = layoutSchema.parse(body.layout) ?? null;
    const idempotencyKey =
      typeof body.idempotencyKey === "string" && body.idempotencyKey
        ? body.idempotencyKey
        : nanoid(16);

    // Optional and never a reason to refuse: which public work this was made from.
    const source = followSourceSchema.safeParse(body.source);

    // 등장인물은 장면(pose.figures)이 단일 진실 공급원이다.
    const missing = unassignedFigureIds(pose);
    if (missing.length)
      return NextResponse.json(
        { error: FRIENDLY.characterUnassigned },
        { status: 400 },
      );
    const characterIds = characterIdsFromPose(pose);
    if (!characterIds.length)
      return NextResponse.json(
        { error: FRIENDLY.sceneEmpty },
        { status: 400 },
      );

    if (!isActiveProvider(provider) || !adapters[provider])
      return NextResponse.json(
        { error: FRIENDLY.unsupportedModel },
        { status: 400 },
      );
    if (!poseRenderDataUrl.startsWith("data:"))
      return NextResponse.json(
        { error: FRIENDLY.badRequest },
        { status: 400 },
      );

    const sb = serverSupabase();
    const demo = await isDemoMode();
    // QStash is the only job queue; without it nothing would ever run the job.
    if (!demo && !qstashConfigured())
      return NextResponse.json({ error: FRIENDLY.unavailable, code: "GENERATION_UNAVAILABLE" }, { status: 503 });

    // 등장인물 전원이 본인 캐릭터이거나 저장해 둔 공유 캐릭터인지 확인 — 한 명이라도 아니면 거절.
    const charRes = await sb
      .from("characters")
      .select("id,owner,ref_path")
      .is("deleted_at", null)
      .in("id", characterIds);
    if (charRes.error) throw charRes.error;
    const usable = new Set(
      (charRes.data ?? [])
        .filter((c) => c.owner === user.id && !isPendingRef(c.ref_path))
        .map((c) => c.id as string),
    );
    for (const c of await sharedCharacters(sb, user.id, characterIds.filter((id) => !usable.has(id)))) usable.add(c.id);
    if (characterIds.some((id) => !usable.has(id)))
      return NextResponse.json(
        { error: FRIENDLY.characterNotFound },
        { status: 404 },
      );

    // 내 그림체는 본인 것만 쓴다.
    if (pose.drawingStyleId && !await drawingStylePaths(sb, user.id, pose.drawingStyleId))
      return NextResponse.json({ error: FRIENDLY.drawingStyleNotFound, code: "DRAWING_STYLE_NOT_FOUND" }, { status: 404 });

    // 대표 캐릭터 — 갤러리 대표 이름에 쓰인다.
    const primaryId = characterIds[0];

    // 렌더 업로드
    const render = dataUrlToBuffer(poseRenderDataUrl);
    const renderExt =
      render.mime === "image/jpeg"
        ? "jpg"
        : render.mime === "image/webp"
          ? "webp"
          : "png";
    // 그림을 만드는 회원의 폴더. 캐릭터를 만든 사람이 탈퇴해도 지워지지 않는다.
    const renderPath = `${user.id}/${nanoid(12)}.${renderExt}`;
    const rup = await uploadImage(RENDER_BUCKET, renderPath, render.buffer, {
      contentType: render.mime,
      upsert: false,
    });
    if (rup.error) throw rup.error;

    // 원자적 enqueue + 예약 차감 (잔액 부족 시 예외)
    const outbox = outboxPublish();
    const enqueueArgs = {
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
    };
    // The publish variant calls the same metered function and names the publish mode in one transaction.
    const enq = outbox
      ? await sb.rpc("enqueue_generation_for_publish", enqueueArgs)
      : await sb.rpc("enqueue_metered_generation", enqueueArgs);
    // Only an explicit database rejection proves that this upload is unused.
    if (enq.error && /HOURLY_GENERATION_LIMIT|GENERATION_IN_PROGRESS|INSUFFICIENT_CREDITS|NO_WALLET|IDEMPOTENCY_KEY_CONFLICT|IDEMPOTENCY_TARGET_DELETED|INVALID_CHARACTER_OWNER/.test(enq.error.message)) {
      const cleanup = await removeImages(RENDER_BUCKET, [renderPath]);
      if (cleanup.error) logFailure("generate cleanup", cleanup.error);
    }
    if (enq.error && /HOURLY_GENERATION_LIMIT/.test(enq.error.message)) {
      return NextResponse.json({ error: FRIENDLY.hourlyGeneration, code: "HOURLY_GENERATION_LIMIT" }, { status: 429 });
    }
    if (enq.error && /GENERATION_IN_PROGRESS/.test(enq.error.message)) {
      return NextResponse.json({ error: FRIENDLY.inProgress, code: "GENERATION_IN_PROGRESS" }, { status: 409 });
    }
    if (enq.error && /INSUFFICIENT_CREDITS|NO_WALLET/.test(enq.error.message)) {
      after(() => trackServer("quota_limit_reached", { kind: "pose" }, { userId: user.id, eventKey: nanoid(), isDemo: demo }));
      return NextResponse.json({ error: FRIENDLY.quota, code: "QUOTA_EXCEEDED" }, { status: 402 });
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
        if (cleanup.error) logFailure("generate cleanup", cleanup.error);
      } catch (error) {
        logFailure("generate cleanup", error);
      }
    }
    after(() => trackServer("generation_queued", { generation_id: generationId, kind: "pose", provider }, { userId: user.id, eventKey: generationId, isDemo: demo }));

    if (source.success) await recordFollow(user.id, generationId, source.data);

    // 비동기 처리: 시연 모드 → 데모 큐(지정 이미지), 아니면 QStash
    const origin = process.env.APP_URL ?? req.nextUrl.origin;
    const queue = demo
      ? demoQueue
      : makeQstashQueue(origin);
    if (outbox && !demo) {
      // The job is committed with its publish mode: if this publish does not go through, the
      // periodic publisher sends it, so the member keeps the accepted job instead of a 503.
      const { publishAcceptedGeneration } = await import("@/lib/jobs/publish");
      await publishAcceptedGeneration(origin, generationId);
    } else if (!await dispatchGeneration(queue, generationId, demo)) {
      return NextResponse.json({ error: FRIENDLY.startFailed, code: "GENERATION_UNAVAILABLE" }, { status: 503 });
    }

    return NextResponse.json(
      { generationId, status: "queued" },
      { status: 202 },
    );
  } catch (e) {
    logFailure("generate enqueue", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
      { status: 500 },
    );
  }
}
