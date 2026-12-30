import OpenAI, { toFile } from "openai";
import {
  GenerateAdapter,
  GenerateInput,
  GenerateResult,
  ConceptInput,
} from "./types";
import { buildPrompt, buildConceptPrompt, buildCreatePrompt, buildViewsPrompt } from "./prompt";
import { withRetry } from "./retry";
import { IMAGE_MODEL_DEFAULT } from "./models";
import { openAIUsage } from "@/lib/generation/usage";
import { trackOpenAICall } from "@/lib/server/ai-call-tracking";

const MODEL = process.env.OPENAI_IMAGE_MODEL ?? IMAGE_MODEL_DEFAULT;

function getClient(apiKeyOverride: string | undefined, tracked: boolean): OpenAI {
  const apiKey = apiKeyOverride?.trim() || process.env.OPENAI_API_KEY;
  if (!apiKey)
    throw new Error(
      "OpenAI API 키가 없습니다. 진입 화면에서 키를 다시 입력해주세요.",
    );
  // Keep retries in withRetry when tracking so each provider attempt is visible.
  return new OpenAI({ apiKey, ...(tracked ? { maxRetries: 0 } : {}) });
}

export const openaiAdapter: GenerateAdapter = {
  id: "openai",
  async generate(input: GenerateInput): Promise<GenerateResult> {
    const styles = input.styleImages?.length ? input.styleImages : input.styleImage ? [input.styleImage] : [];
    const prompt = buildPrompt(
      input.characters.map((c) => ({ name: c.name, meta: c.meta })),
      input.figures,
      input.pose,
      input.extraPrompt,
      styles.length,
      input.sceneAnalysis,
      input.sceneFacing,
      Boolean(input.compositionImage),
      input.viewImages,
    );
    const tracked = Boolean(input.generationId || input.writeEvent);
    const openai = getClient(input.apiKey, tracked);
    const styleFiles = await Promise.all(styles.map((image, i) =>
      toFile(image.buffer, `style${styles.length > 1 ? i + 1 : ""}.${guessExt(image.mime)}`, { type: image.mime })));

    const refFiles = await Promise.all(
      input.characters.map((c, i) =>
        toFile(c.image.buffer, `ref${i + 1}.${guessExt(c.image.mime)}`, {
          type: c.image.mime,
        }),
      ),
    );
    const poseFile = await toFile(
      input.poseRenderImage.buffer,
      `pose.${guessExt(input.poseRenderImage.mime)}`,
      { type: input.poseRenderImage.mime },
    );

    const images = [...refFiles, poseFile, ...styleFiles];
    if (input.compositionImage) {
      images.push(await toFile(
        input.compositionImage.buffer,
        `composition.${guessExt(input.compositionImage.mime)}`,
        { type: input.compositionImage.mime },
      ));
    }

    for (const [i, { view, image }] of (input.viewImages ?? []).entries()) {
      images.push(await toFile(image.buffer, `${view}${i + 1}.${guessExt(image.mime)}`, { type: image.mime }));
    }

    const size = pickPoseOpenAISize(input.size);
    const [width, height] = size.split("x").map(Number);
    const background = backgroundParams(input.pose.background);
    const request = () => openai.images.edit({
      model: MODEL,
      // 배열 순서가 프롬프트의 [IMAGE n] 번호다. 캐릭터들이 먼저(1..N),
      // 합성 포즈 렌더(N+1), 선택적 스타일, 선택적 구도 참고, 선택적 옆·뒤 순서다.
      image: images,
      prompt,
      size,
      quality: "high",
      ...background,
    });
    const result = await withRetry("OpenAI gpt-image-2", () => tracked
      ? trackOpenAICall({
        operation: "image_generation",
        model: MODEL,
        generationId: input.generationId,
        traceId: input.traceId,
        writeEvent: input.writeEvent,
        input: {
          texts: [prompt],
          images: [
            ...input.characters.map(({ image }) => ({ role: "character_reference", bytes: image.buffer.length })),
            { role: "pose_render", bytes: input.poseRenderImage.buffer.length },
            ...styles.map((image) => ({ role: "style_reference", bytes: image.buffer.length })),
            ...(input.compositionImage ? [{ role: "rag_reference", bytes: input.compositionImage.buffer.length }] : []),
            ...(input.viewImages ?? []).map(({ view, image }) => ({ role: `character_${view}`, bytes: image.buffer.length })),
          ],
          width, height, quality: "high", background: background.background,
        },
      }, request)
      : request());

    const b64 = result.data?.[0]?.b64_json;
    if (!b64) throw new Error("OpenAI: no image returned");
    return {
      buffer: Buffer.from(b64, "base64"),
      mime: "image/png",
      prompt,
      model: MODEL,
      usage: openAIUsage(result.usage),
      requestId: result._request_id ?? null,
    };
  },

  // 캐릭터 그림: 사진 한 장 다듬기(옛 작업), 선택으로 새로 만들기, 앞 그림으로 옆·뒤 만들기.
  async generateConcept(input: ConceptInput): Promise<GenerateResult> {
    const references = input.mode === "create"
      ? (input.images ?? []).map(({ role, image }) => ({ role: `${role}_reference`, image }))
      : input.referenceImage ? [{ role: "character_reference", image: input.referenceImage }] : [];
    if (input.mode !== "create" && !references.length) throw new Error("concept reference image missing");
    const prompt = input.mode === "create"
      ? buildCreatePrompt(input.characterName, input.characterMeta, (input.images ?? []).map(({ role }) => role))
      : input.mode === "views" ? buildViewsPrompt(input.characterName, input.characterMeta)
        : buildConceptPrompt(input.characterName, input.characterMeta, input.extraPrompt);
    const tracked = Boolean(input.generationId || input.writeEvent);
    const openai = getClient(input.apiKey, tracked);
    const files = await Promise.all(references.map(({ image }, i) =>
      toFile(image.buffer, `ref${references.length > 1 ? i + 1 : ""}.${guessExt(image.mime)}`, { type: image.mime })));
    // Side and back share one landscape sheet, whatever frame the job names.
    const size = input.mode === "views" ? "1536x1024" : pickOpenAISize(input.size);
    const [width, height] = size.split("x").map(Number);
    // Opaque: a transparent sheet would show the page behind the character. The older job keeps its call.
    const background = input.mode ? backgroundParams("auto") : {};
    // Choices alone have no picture to edit.
    const request = () => files.length
      ? openai.images.edit({ model: MODEL, image: files, prompt, size, quality: "high", ...background })
      : openai.images.generate({ model: MODEL, prompt, size, quality: "high", ...background });
    const result = await withRetry("OpenAI gpt-image-2", () => tracked
      ? trackOpenAICall({
        operation: "concept_generation",
        model: MODEL,
        generationId: input.generationId,
        traceId: input.traceId,
        writeEvent: input.writeEvent,
        input: {
          texts: [prompt],
          images: references.map(({ role, image }) => ({ role, bytes: image.buffer.length })),
          width, height, quality: "high", ...("background" in background ? { background: background.background } : {}),
        },
      }, request)
      : request());

    const b64 = result.data?.[0]?.b64_json;
    if (!b64) throw new Error("OpenAI: no image returned");
    return {
      buffer: Buffer.from(b64, "base64"),
      mime: "image/png",
      prompt,
      model: MODEL,
      usage: openAIUsage(result.usage),
      requestId: result._request_id ?? null,
    };
  },
};

/**
 * Workshop background choice -> gpt-image-2 family `background` parameter. Sent
 * explicitly: sunburst answers an unset (auto) background with a transparent one,
 * so "auto" and "white" ask for an opaque image to keep their old look. A scene
 * saved before the choice existed (undefined) is "auto". Transparency needs PNG.
 */
export function backgroundParams(
  background: "auto" | "white" | "transparent" | undefined,
  model: string = MODEL,
): { background: "transparent" | "opaque"; output_format?: "png" } | Record<string, never> {
  if (!model.startsWith("gpt-image-2")) return {};
  return background === "transparent" ? { background: "transparent", output_format: "png" } : { background: "opaque" };
}

/**
 * Output size of a pose generation: the workshop frame's own pixel size, so the
 * result has the captured PNG's aspect ratio. gpt-image-2 takes any WIDTHxHEIGHT
 * whose edges are multiples of 16, with a ratio within 1:3..3:1, at most 3840 px
 * on an edge and 655,360..8,294,400 pixels (openai SDK 6.37 ImageEditParams.size
 * and the image generation guide, read 2026-12-05). Every CANVAS_SIZES entry
 * meets that. Another model, or a size that does not, keeps the nearest
 * standard size.
 */
export function pickPoseOpenAISize(size: { w: number; h: number }, model: string = MODEL): string {
  const { w, h } = size;
  const exact = model.startsWith("gpt-image-2") &&
    Number.isInteger(w) && Number.isInteger(h) && w % 16 === 0 && h % 16 === 0 &&
    Math.max(w, h) <= 3840 && Math.max(w, h) / Math.min(w, h) <= 3 &&
    w * h >= 655_360 && w * h <= 8_294_400;
  return exact ? `${w}x${h}` : pickOpenAISize(size);
}

// The three standard sizes every GPT image model takes. Concept art keeps
// these: its output is not compared against a workshop frame.
export function pickOpenAISize(size: {
  w: number;
  h: number;
}): "1024x1024" | "1024x1536" | "1536x1024" {
  const ratio = size.w / size.h;
  if (ratio > 1.15) return "1536x1024";
  if (ratio < 0.87) return "1024x1536";
  return "1024x1024";
}

function guessExt(mime: string): string {
  if (mime.includes("png")) return "png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg";
  if (mime.includes("webp")) return "webp";
  return "png";
}
