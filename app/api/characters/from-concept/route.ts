import { z } from "zod";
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
import { drawingStylePaths } from "@/lib/generation/drawing-style";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";
import { pendingRef, type ConceptJob } from "@/lib/characters/concept-job";
import { REFERENCE_LIMITS, type ReferenceRole } from "@/lib/characters/creation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30; // 시연 모드 after() 백그라운드 작업(지연+업로드) 여유

// Outbox publishing (0023): on only with GENERATION_EXECUTION_LEASE and GENERATION_OUTBOX_PUBLISH.
const outboxPublish = () => process.env.GENERATION_EXECUTION_LEASE === "true" && process.env.GENERATION_OUTBOX_PUBLISH === "true";

// 캐릭터를 만들고 그림 생성 job을 넣는다(컨셉아트 1회 차감).
// FormData: name, meta(JSON), provider?, mode?
//   mode 없음 — file(File), thumb?: 사진 한 장을 다듬는다. 배포 전에 열어 둔 화면이 쓴다.
//   mode=views — file(앞 그림), thumb?: 옆·뒤를 한 장에 그린다. 캐릭터의 그림은 앞 그림 그대로다.
//   mode=create — style·outfit·mood(File, 각 3장까지) 또는 style 대신 drawingStyleId(내 그림체): 고른 내용(meta.creation)으로 새로 그린다. 끝날 때까지 캐릭터는 pending이다.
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

    const modeRaw = form.get("mode");
    if (modeRaw !== null && modeRaw !== "create" && modeRaw !== "views")
      return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });
    const mode = modeRaw as ConceptJob["mode"] | null;
    const references = mode !== "create" ? [] : (Object.keys(REFERENCE_LIMITS) as ReferenceRole[]).flatMap((role) =>
      form.getAll(role).filter((f): f is File => f instanceof File && f.size > 0).map((file) => ({ role, file })));
    if (references.some(({ role }) => references.filter((item) => item.role === role).length > REFERENCE_LIMITS[role]))
      return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });

    const source = mode !== "create" && file instanceof File && file.size > 0 ? file : null;
    if (mode !== "create" && !source)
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
    for (const f of [...(source ? [source] : []), ...(source && thumb instanceof File ? [thumb] : []), ...references.map(({ file }) => file)]) {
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

    // mode=create: my own style's pictures take the place of uploaded style pictures.
    const styleId = mode === "create" ? form.get("drawingStyleId") : null;
    const ownStyle = styleId === null ? [] : z.string().uuid().safeParse(styleId).success ? await drawingStylePaths(sb, user.id, String(styleId)) : null;
    if (!ownStyle) return NextResponse.json({ error: FRIENDLY.drawingStyleNotFound, code: "DRAWING_STYLE_NOT_FOUND" }, { status: 404 });
    if (ownStyle.length && references.some(({ role }) => role === "style"))
      return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });

    const prefix = nanoid(12);
    const uploaded: string[] = [];
    const upload = async (f: File, label: string) => {
      const ext = f.type.includes("png") ? "png" : f.type.includes("webp") ? "webp" : "jpg";
      const path = `${prefix}/${label}.${ext}`;
      const up = await uploadImage(REF_BUCKET, path, Buffer.from(await f.arrayBuffer()), { contentType: f.type, upsert: false });
      if (up.error) throw up.error;
      uploaded.push(path);
      return path;
    };
    const refPath = source ? await upload(source, mode === "views" ? "front" : "rough") : pendingRef(prefix);
    const images: ConceptJob["images"] = [];
    for (const [i, { role, file: f }] of references.entries()) images.push({ role, path: await upload(f, `${role}-${i}`) });

    let thumbPath: string | null = null;
    if (source && thumb instanceof File && thumb.size > 0) thumbPath = await upload(thumb, "thumb");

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

    // Listed as assets so that deleting the account removes the files too.
    const assets = [...(source ? [{ kind: "front", path: refPath }] : []), ...images.map(({ path }) => ({ kind: "extra", path }))];
    if (assets.length) {
      const aRes = await sb.from("character_assets").insert(assets.map((asset, sort) => ({ character_id: characterId, owner: user.id, ...asset, sort })));
      if (aRes.error) throw aRes.error;
    }

    // 컨셉 생성 job enqueue (예약 차감 포함)
    const outbox = outboxPublish();
    const enqueueArgs = {
      p_character_id: characterId,
      p_provider: provider,
      p_pose: mode ? { concept: { mode, images: [...ownStyle.map((path) => ({ role: "style", path })), ...images] } } : {},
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
        const removed = await removeImages(REF_BUCKET, uploaded);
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
