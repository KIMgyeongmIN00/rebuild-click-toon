import { ALLOWED_MIME, MAX_BYTES } from "@/lib/storage/character-upload";
import { after, NextRequest, NextResponse } from "next/server";
import { trackServer } from "@/lib/analytics/server";
import { nanoid } from "nanoid";
import { REF_BUCKET, serverSupabase } from "@/lib/supabase/server";
import { removeImages, uploadImage } from "@/lib/storage/images";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { getSessionUser } from "@/lib/supabase/session";
import { characterMetaSchema } from "@/types/character";
import { adapters } from "@/lib/providers";
import { GENERATION_PROVIDER, isActiveProvider, type Provider } from "@/lib/providers/types";
import { dispatchGeneration } from "@/lib/jobs/dispatch";
import { makeQstashQueue, qstashConfigured } from "@/lib/jobs/qstash";
import { demoQueue } from "@/lib/jobs/demo";
import { isDemoMode } from "@/lib/demo";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30; // 시연 모드 after() 백그라운드 작업(지연+업로드) 여유

// Outbox publishing (0023): on only with GENERATION_EXECUTION_LEASE and GENERATION_OUTBOX_PUBLISH.
const outboxPublish = () => process.env.GENERATION_EXECUTION_LEASE === "true" && process.env.GENERATION_OUTBOX_PUBLISH === "true";

// 경로 B — 단일 러프 이미지로 캐릭터 생성 + AI 컨셉아트 job enqueue.
// FormData: file(File), thumb?(File), name, meta(JSON), provider?
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });

    const form = await req.formData();
    const file = form.get("file");
    const thumb = form.get("thumb");
    const name = String(form.get("name") ?? "").trim();
    const metaRaw = String(form.get("meta") ?? "{}");
    const provider = String(form.get("provider") ?? GENERATION_PROVIDER) as Provider;

    if (!(file instanceof File) || file.size === 0)
      return NextResponse.json(
        { error: FRIENDLY.characterImageRequired },
        { status: 400 },
      );
    if (!name)
      return NextResponse.json({ error: FRIENDLY.characterNameRequired }, { status: 400 });
    if (!isActiveProvider(provider) || !adapters[provider])
      return NextResponse.json(
        { error: FRIENDLY.unsupportedModel },
        { status: 400 },
      );
    for (const f of [file, ...(thumb instanceof File ? [thumb] : [])]) {
      if (!ALLOWED_MIME.includes(f.type))
        return NextResponse.json(
          { error: FRIENDLY.imageType },
          { status: 400 },
        );
      if (f.size > MAX_BYTES)
        return NextResponse.json(
          { error: FRIENDLY.imageTooLarge },
          { status: 400 },
        );
    }
    let meta;
    try {
      meta = characterMetaSchema.parse(JSON.parse(metaRaw));
    } catch {
      return NextResponse.json({ error: FRIENDLY.characterMeta }, { status: 400 });
    }

    const sb = serverSupabase();
    const demo = await isDemoMode();
    // QStash is the only job queue; without it nothing would ever run the job.
    if (!demo && !qstashConfigured())
      return NextResponse.json({ error: FRIENDLY.unavailable, code: "GENERATION_UNAVAILABLE" }, { status: 503 });

    // 러프 이미지 업로드 → 초기 ref
    const prefix = nanoid(12);
    const ext = file.type.includes("png")
      ? "png"
      : file.type.includes("webp")
        ? "webp"
        : "jpg";
    const refPath = `${prefix}/rough.${ext}`;
    const up = await uploadImage(REF_BUCKET, refPath, Buffer.from(await file.arrayBuffer()), {
      contentType: file.type,
      upsert: false,
    });
    if (up.error) throw up.error;

    let thumbPath: string | null = null;
    if (thumb instanceof File && thumb.size > 0) {
      thumbPath = `${prefix}/thumb.png`;
      const t = await uploadImage(REF_BUCKET, thumbPath, Buffer.from(await thumb.arrayBuffer()), {
        contentType: thumb.type,
        upsert: false,
      });
      if (t.error) throw t.error;
    }

    const insert = await sb
      .from("characters")
      .insert({
        name,
        ref_path: refPath,
        thumb_path: thumbPath,
        meta,
        owner: user.id,
      })
      .select("*")
      .single();
    if (insert.error) throw insert.error;
    const characterId = insert.data.id as string;

    const aRes = await sb.from("character_assets").insert({
      character_id: characterId,
      owner: user.id,
      kind: "front",
      path: refPath,
      sort: 0,
    });
    if (aRes.error) throw aRes.error;

    // 컨셉 생성 job enqueue (예약 차감 포함)
    const outbox = outboxPublish();
    const enqueueArgs = {
      p_character_id: characterId,
      p_provider: provider,
      p_pose: {},
      p_render_path: null,
      p_extra_prompt: null,
      p_idempotency_key: nanoid(16),
      p_owner: user.id,
      p_kind: "concept",
      // Only demo mode skips charging; plans (free/paid/admin) are decided in the DB.
      p_unlimited: demo,
    };
    // The publish variant calls the same metered function and names the publish mode in one transaction.
    const enq = outbox
      ? await sb.rpc("enqueue_generation_for_publish", enqueueArgs)
      : await sb.rpc("enqueue_metered_generation", enqueueArgs);
    // On an explicit transactional rejection, remove only this request's
    // newly created character and files. Unknown failures must be preserved.
    if (enq.error && /HOURLY_GENERATION_LIMIT|GENERATION_IN_PROGRESS|INSUFFICIENT_CREDITS|NO_WALLET/.test(enq.error.message)) {
      const cleanup = await sb.from("characters").delete().eq("id", characterId).eq("owner", user.id).select("id");
      if (cleanup.error) logFailure("concept cleanup", cleanup.error);
      else if (cleanup.data?.length) {
        const removed = await removeImages(REF_BUCKET, [refPath, ...(thumbPath ? [thumbPath] : [])]);
        if (removed.error) logFailure("concept file cleanup", removed.error);
      }
    }
    if (enq.error && /HOURLY_GENERATION_LIMIT/.test(enq.error.message)) {
      return NextResponse.json({ error: FRIENDLY.hourlyGeneration, code: "HOURLY_GENERATION_LIMIT" }, { status: 429 });
    }
    if (enq.error && /GENERATION_IN_PROGRESS/.test(enq.error.message)) {
      return NextResponse.json({ error: FRIENDLY.inProgress, code: "GENERATION_IN_PROGRESS" }, { status: 409 });
    }
    if (enq.error && /INSUFFICIENT_CREDITS|NO_WALLET/.test(enq.error.message)) {
      after(() => trackServer("quota_limit_reached", { kind: "concept" }, { userId: user.id, eventKey: nanoid(), isDemo: demo }));
      return NextResponse.json({ error: FRIENDLY.quota, code: "QUOTA_EXCEEDED" }, { status: 402 });
    }
    if (enq.error) throw enq.error;
    const generationId = enq.data as string;
    after(() => trackServer("generation_queued", { generation_id: generationId, kind: "concept", provider }, { userId: user.id, eventKey: generationId, isDemo: demo }));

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
      { character: insert.data, generationId },
      { status: 202 },
    );
  } catch (e) {
    logFailure("characters/from-concept", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
      { status: 500 },
    );
  }
}
