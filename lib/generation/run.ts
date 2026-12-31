import { randomUUID } from "node:crypto";
import { drawingStylePaths } from "@/lib/generation/drawing-style";
import { nanoid } from "nanoid";
import { REF_BUCKET, RESULT_BUCKET, serverSupabase } from "@/lib/supabase/server";
import { adapters } from "@/lib/providers";
import { Provider, ReferenceImage } from "@/lib/providers/types";
import { imageExtension } from "@/lib/generation/image-format";
import type { GenerationUsage } from "@/lib/generation/usage";
import { CANVAS_SIZES, figureLayoutSchema, parsePoseState } from "@/types/pose";
import { characterIdsFromPose, buildPromptFigures } from "@/lib/generation/figures";
import { characterMetaSchema } from "@/types/character";
import { loadGenerationCharactersOrdered } from "@/lib/generation/characters";
import { conceptJobOf } from "@/lib/characters/concept-job";
import { characterViews } from "@/lib/generation/character-views";
import { z } from "zod";
import { PAINT_STYLES } from "@/lib/pose/paint-styles";
import { preAnalysisMode, runPreAnalysis, type PreAnalysisRecord } from "@/lib/generation/pre-analysis";

import { inactiveVisualRag, prepareVisualRag, visualRagFlags, type RagSummary } from "@/lib/rag/runtime";
import { downloadImage, uploadImage } from "@/lib/storage/images";
import { logFailure, redact } from "@/lib/server/log";

const RENDER_BUCKET = "renders";

async function downloadRef(path: string): Promise<ReferenceImage> {
  const dl = await downloadImage(REF_BUCKET, path);
  if (dl.error || !dl.data) throw dl.error ?? new Error("ref download failed");
  return {
    buffer: Buffer.from(await dl.data.arrayBuffer()),
    mime: dl.data.type || "image/png",
  };
}

// The chosen style's sample picture (public/styles/ref), served as a static asset of this
// app. Without it the generation still runs on the written art direction alone.
async function loadStyleImage(style: keyof typeof PAINT_STYLES | undefined): Promise<ReferenceImage | undefined> {
  const path = style ? PAINT_STYLES[style].reference : null;
  const origin = process.env.APP_URL;
  if (!path || !origin) return undefined;
  try {
    const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { buffer: Buffer.from(await response.arrayBuffer()), mime: response.headers.get("content-type")?.split(";")[0] || "image/jpeg" };
  } catch (error) {
    logFailure("generation style reference not loaded", error, { style });
    return undefined;
  }
}

// queued/processing generation row 하나를 실제로 생성 실행한다. 입력(등장인물·
// 레퍼런스·포즈 렌더·포즈·추가지시)을 row + storage에서 읽어 프로바이더 어댑터를
// 호출하고 결과를 업로드한 뒤 출력 필드를 반환한다. 실패 시 throw(호출자가 failed 처리).
//
// AI 키는 서버 env 폴백(`lib/providers/*`)을 사용한다.
export type GenerationRunResult = {
  resultPath: string;
  model: string;
  prompt: string;
  /** Same metadata the Trigger.dev worker reports; see recordProviderAudit. */
  audit: {
    provider: Provider; model: string; requestId: string | null; durationMs: number; usage: GenerationUsage | null;
    /** Pre-generation analysis result for operational logs. */
    preAnalysis?: PreAnalysisRecord;
    /** Visual retrieval result, present only while a RAG flag is on. */
    rag?: RagSummary;
  };
};

/**
 * Checkpoints of a leased execution (lib/jobs/leased-run.ts). Without hooks the run behaves
 * as before. A hook that throws stops the run at that point.
 */
export type GenerationRunHooks = {
  /** Immediately before the paid image request; throws when this execution lost the job. */
  beforeSubmit?: () => Promise<void>;
  /** Before the upload, with the path and bytes about to be stored. */
  beforeStore?: (result: { resultPath: string; model: string; prompt: string; bytes: Uint8Array }) => Promise<void>;
  /** The upload reported an error. True when the object is nevertheless stored intact. */
  storeFailed?: (resultPath: string) => Promise<boolean>;
  /** The upload is confirmed. */
  afterStore?: (resultPath: string) => Promise<void>;
};

export async function runGeneration(generationId: string, hooks: GenerationRunHooks = {}): Promise<GenerationRunResult> {
  const traceId = randomUUID();
  const sb = serverSupabase();

  const genRes = await sb
    .from("generations")
    .select("*")
    .eq("id", generationId)
    .single();
  if (genRes.error) throw genRes.error;
  const gen = genRes.data;

  const provider = gen.provider as Provider;
  const adapter = adapters[provider];
  if (!adapter) throw new Error(`unknown provider: ${provider}`);

  let result;
  let preAnalysis: PreAnalysisRecord | undefined;
  const ragEnabled = visualRagFlags();
  let ragSummary: RagSummary | undefined;
  // Measures only the provider call, not storage downloads, as the worker does.
  let providerStartedAt = 0;
  if (gen.kind === "concept") {
    // 캐릭터 그림: 포즈 렌더 없이 캐릭터 1명만 그린다. 무엇을 그릴지는 conceptJobOf(없으면 사진 다듬기).
    const job = conceptJobOf(gen.pose);
    const [character] = await loadGenerationCharactersOrdered(sb, gen, [gen.character_id]);
    const meta = characterMetaSchema.parse(character.meta);
    const dims = CANVAS_SIZES["3:4"];
    const [referenceImage, images] = await Promise.all([
      job?.mode === "create" ? undefined : downloadRef(character.ref_path),
      Promise.all((job?.images ?? []).map(async ({ role, path }) => ({ role, image: await downloadRef(path) }))),
    ]);
    ragSummary = inactiveVisualRag({ generationId, traceId }, ragEnabled);
    await hooks.beforeSubmit?.();
    providerStartedAt = Date.now();
    result = await adapter.generateConcept({
      generationId,
      traceId,
      characterName: character.name,
      characterMeta: meta,
      referenceImage,
      ...(job ? { mode: job.mode, images } : {}),
      extraPrompt: gen.extra_prompt ?? undefined,
      apiKey: undefined, // 서버 키(env)
      size: { w: dims.w, h: dims.h, aspect: "3:4" },
    });
  } else {
    if (!gen.render_path) throw new Error("render_path missing");
    const scene = parsePoseState(gen.pose);
    // 내 그림체 may have been deleted after the request: the built-in style of the same scene is used then.
    const ownStyle = scene.drawingStyleId ? await drawingStylePaths(sb, gen.owner, scene.drawingStyleId) : null;
    const pose = ownStyle ? scene : { ...scene, drawingStyleId: undefined };

    // 등장인물은 장면에서 뽑는다. character_id는 대표 1명일 뿐.
    // 구 행(캐릭터 배정 정보가 pose에 없음)은 대표 캐릭터 1명으로 떨어진다.
    const fromPose = characterIdsFromPose(pose);
    const ids = fromPose.length ? fromPose : [gen.character_id as string];
    const characters = await loadGenerationCharactersOrdered(sb, gen, ids);
    const layout = z
      .array(figureLayoutSchema)
      .safeParse(gen.figure_layout);

    // A missing side or back picture never stops the generation; the front one is enough.
    const loadViews = async () => {
      try {
        const views = provider === "openai" ? await characterViews(sb, pose, ids) : [];
        return await Promise.all(views.map(async ({ path, ...view }) => ({ ...view, image: await downloadRef(path) })));
      } catch (error) {
        logFailure("generation character view not loaded", error, { generationId });
        return [];
      }
    };
    const [refs, styleImage, styleImages, viewImages] = await Promise.all([
      Promise.all(characters.map((c) => downloadRef(c.ref_path))),
      ownStyle ? undefined : loadStyleImage(pose.style),
      ownStyle ? Promise.all(ownStyle.map(downloadRef)) : undefined,
      loadViews(),
    ]);

    // 입력 포즈 렌더
    const rDl = await downloadImage(RENDER_BUCKET, gen.render_path);
    if (rDl.error || !rDl.data)
      throw rDl.error ?? new Error("render download failed");

    const aspect = pose.aspect ?? "3:4";
    const dims = CANVAS_SIZES[aspect] ?? CANVAS_SIZES["3:4"];
    const poseRenderImage = {
      buffer: Buffer.from(await rDl.data.arrayBuffer()),
      mime: rDl.data.type || "image/png",
    };

    const figures = buildPromptFigures(
      pose,
      ids,
      layout.success ? layout.data : null,
    );
    const mode = preAnalysisMode();
    const rag = await prepareVisualRag(sb, {
      ownerId: gen.owner,
      generationId,
      traceId,
      pose,
      figures,
      excludedPaths: [gen.render_path, ...characters.map((character) => character.ref_path)],
    }, { analysis: ragEnabled.analysis && mode === "full", generation: ragEnabled.generation && provider === "openai" }, ragEnabled);
    ragSummary = rag.summary;

    // QA-02: optional block before the image call (PRE_ANALYSIS_MODE off|facing|full).
    // It never throws. off: the prompt is the usual one. facing: the rig facing
    // block, no call. full: the analysis; on a failure the facing block instead.
    const analysed = await runPreAnalysis({
      pose,
      figures,
      characterNames: characters.map((c) => c.name),
      poseRenderImage,
      extraPrompt: gen.extra_prompt ?? undefined,
    }, { mode, examples: rag.examples, generationId, traceId });
    preAnalysis = analysed.record;
    if (preAnalysis.outcome !== "disabled") {
      // Why an analysis was not used, and where the rig overrode it, are only recorded here.
      console.info("[generation] pre-analysis", {
        generationId, traceId, outcome: preAnalysis.outcome, model: preAnalysis.model, durationMs: preAnalysis.durationMs,
        ...(preAnalysis.reason ? { reason: redact(preAnalysis.reason) } : {}), overrides: preAnalysis.overrides,
      });
    }

    await hooks.beforeSubmit?.();
    providerStartedAt = Date.now();
    result = await adapter.generate({
      generationId,
      traceId,
      characters: characters.map((c, i) => ({
        name: c.name,
        meta: characterMetaSchema.parse(c.meta),
        image: refs[i],
      })),
      figures,
      poseRenderImage,
      styleImage,
      ...(styleImages ? { styleImages } : {}),
      compositionImage: rag.compositionImage,
      ...(viewImages.length ? { viewImages } : {}),
      pose,
      sceneAnalysis: analysed.analysis,
      sceneFacing: analysed.facing,
      extraPrompt: gen.extra_prompt ?? undefined,
      apiKey: undefined, // 서버 키(env)
      size: { w: dims.w, h: dims.h, aspect },
    });
  }

  const durationMs = Date.now() - providerStartedAt;
  // Reject a MIME type the result bucket cannot serve, as the worker does.
  const ext = imageExtension(result.mime);
  if (!ext) throw new Error("unsupported provider image MIME type");
  // The folder of the member who made the work, not of the character: its maker may be someone else who leaves.
  const resultPath = `${gen.owner}/${nanoid(12)}.${ext}`;
  await hooks.beforeStore?.({ resultPath, model: result.model, prompt: result.prompt, bytes: result.buffer });
  const up = await uploadImage(RESULT_BUCKET, resultPath, result.buffer, {
    contentType: result.mime,
    upsert: false,
  });
  // An upload error can hide a committed object; the hook decides which it was.
  if (up.error && !(await hooks.storeFailed?.(resultPath))) throw up.error;
  await hooks.afterStore?.(resultPath);

  return {
    resultPath,
    model: result.model,
    prompt: result.prompt,
    audit: { provider, model: result.model, requestId: result.requestId ?? null, durationMs, usage: result.usage ?? null, ...(preAnalysis ? { preAnalysis } : {}), ...(ragSummary ? { rag: ragSummary } : {}) },
  };
}
