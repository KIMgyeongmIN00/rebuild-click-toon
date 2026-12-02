import { after, NextRequest, NextResponse } from "next/server";
import { trackServer } from "@/lib/analytics/server";
import { nanoid } from "nanoid";
import { REF_BUCKET, serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { characterMetaSchema } from "@/types/character";
import { adapters } from "@/lib/providers";
import { GENERATION_PROVIDER, isActiveProvider, type Provider } from "@/lib/providers/types";
import { dispatchGeneration } from "@/lib/jobs/dispatch";
import { makeQstashQueue, qstashConfigured } from "@/lib/jobs/qstash";
import { demoQueue } from "@/lib/jobs/demo";
import { isDemoMode } from "@/lib/demo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30; // 시연 모드 after() 백그라운드 작업(지연+업로드) 여유

const ALLOWED_MIME = ["image/png", "image/jpeg", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;

// 경로 B — 단일 러프 이미지로 캐릭터 생성 + AI 컨셉아트 job enqueue.
// FormData: file(File), thumb?(File), name, meta(JSON), provider?
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });

    const form = await req.formData();
    const file = form.get("file");
    const thumb = form.get("thumb");
    const name = String(form.get("name") ?? "").trim();
    const metaRaw = String(form.get("meta") ?? "{}");
    const provider = String(form.get("provider") ?? GENERATION_PROVIDER) as Provider;

    if (!(file instanceof File) || file.size === 0)
      return NextResponse.json(
        { error: "캐릭터 이미지가 필요합니다." },
        { status: 400 },
      );
    if (!name)
      return NextResponse.json({ error: "name required" }, { status: 400 });
    if (!isActiveProvider(provider) || !adapters[provider])
      return NextResponse.json(
        { error: "지원하지 않는 AI 모델입니다." },
        { status: 400 },
      );
    for (const f of [file, ...(thumb instanceof File ? [thumb] : [])]) {
      if (!ALLOWED_MIME.includes(f.type))
        return NextResponse.json(
          { error: "PNG·JPG·WEBP 이미지만 업로드할 수 있어요." },
          { status: 400 },
        );
      if (f.size > MAX_BYTES)
        return NextResponse.json(
          { error: "이미지가 너무 큽니다 (최대 10MB)." },
          { status: 400 },
        );
    }
    const meta = characterMetaSchema.parse(JSON.parse(metaRaw));

    const sb = serverSupabase();
    const demo = await isDemoMode();
    // QStash is the only job queue; without it nothing would ever run the job.
    if (!demo && !qstashConfigured())
      return NextResponse.json({ error: "AI 생성 서비스가 일시적으로 준비되지 않았습니다.", code: "GENERATION_UNAVAILABLE" }, { status: 503 });

    // 러프 이미지 업로드 → 초기 ref
    const prefix = nanoid(12);
    const ext = file.type.includes("png")
      ? "png"
      : file.type.includes("webp")
        ? "webp"
        : "jpg";
    const refPath = `${prefix}/rough.${ext}`;
    const up = await sb.storage
      .from(REF_BUCKET)
      .upload(refPath, Buffer.from(await file.arrayBuffer()), {
        contentType: file.type,
        upsert: false,
      });
    if (up.error) throw up.error;

    let thumbPath: string | null = null;
    if (thumb instanceof File && thumb.size > 0) {
      thumbPath = `${prefix}/thumb.png`;
      const t = await sb.storage
        .from(REF_BUCKET)
        .upload(thumbPath, Buffer.from(await thumb.arrayBuffer()), {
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
    const enq = await sb.rpc("enqueue_metered_generation", {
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
    });
    // On an explicit transactional rejection, remove only this request's
    // newly created character and files. Unknown failures must be preserved.
    if (enq.error && /HOURLY_GENERATION_LIMIT|GENERATION_IN_PROGRESS|INSUFFICIENT_CREDITS|NO_WALLET/.test(enq.error.message)) {
      const cleanup = await sb.from("characters").delete().eq("id", characterId).eq("owner", user.id).select("id");
      if (cleanup.error) console.error("[concept cleanup]", cleanup.error);
      else if (cleanup.data?.length) {
        const removed = await sb.storage.from(REF_BUCKET).remove([refPath, ...(thumbPath ? [thumbPath] : [])]);
        if (removed.error) console.error("[concept file cleanup]", removed.error);
      }
    }
    if (enq.error && /HOURLY_GENERATION_LIMIT/.test(enq.error.message)) {
      return NextResponse.json({ error: "시간당 새로운 AI 생성은 3회까지 가능합니다. 잠시 후 다시 시도해 주세요.", code: "HOURLY_GENERATION_LIMIT" }, { status: 429 });
    }
    if (enq.error && /GENERATION_IN_PROGRESS/.test(enq.error.message)) {
      return NextResponse.json({ error: "이미 생성 중인 작업이 있습니다. 완료된 후 다시 시도해 주세요.", code: "GENERATION_IN_PROGRESS" }, { status: 409 });
    }
    if (enq.error && /INSUFFICIENT_CREDITS|NO_WALLET/.test(enq.error.message)) {
      after(() => trackServer("quota_limit_reached", { kind: "concept" }, { userId: user.id, eventKey: nanoid(), isDemo: demo }));
      return NextResponse.json({ error: "지금은 생성할 수 없습니다. 무료 생성은 쓴 시점에서 24시간이 지나면 1회씩 다시 채워지고, 이용권은 남은 크레딧으로 생성합니다.", code: "QUOTA_EXCEEDED" }, { status: 402 });
    }
    if (enq.error) throw enq.error;
    const generationId = enq.data as string;
    after(() => trackServer("generation_queued", { generation_id: generationId, kind: "concept", provider }, { userId: user.id, eventKey: generationId, isDemo: demo }));

    const origin = process.env.APP_URL ?? req.nextUrl.origin;
    const queue = demo
      ? demoQueue
      : makeQstashQueue(origin);
    if (!await dispatchGeneration(queue, generationId, demo)) {
      return NextResponse.json({ error: "생성 작업을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.", code: "GENERATION_UNAVAILABLE" }, { status: 503 });
    }

    return NextResponse.json(
      { character: insert.data, generationId },
      { status: 202 },
    );
  } catch (e) {
    console.error("[characters/from-concept]", e);
    return NextResponse.json(
      { error: "내부 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}
