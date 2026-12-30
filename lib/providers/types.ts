import { PoseState } from "@/types/pose";
import { CharacterMeta } from "@/types/character";
import type { PromptFigure } from "./prompt";
import type { SceneAnalysis, SceneFacing } from "./scene-analysis";
import type { GenerationUsage } from "@/lib/generation/usage";
import type { AiCallWriter } from "@/lib/server/ai-call-tracking";

export type ReferenceImage = { buffer: Buffer; mime: string };

export type GenerateCharacter = {
  name: string;
  meta: CharacterMeta;
  image: ReferenceImage;
};

export type ModelCallContext = {
  /** Server job identifier for per-call AI usage tracking. */
  generationId?: string;
  traceId?: string;
  writeEvent?: AiCallWriter;
};

export type GenerateInput = ModelCallContext & {
  /**
   * 장면에 등장하는 캐릭터들. **배열 순서가 곧 프롬프트의 [IMAGE 1..N]**이며,
   * 어댑터가 이미지를 실어 보내는 순서와 반드시 일치해야 한다 — 두 이미지 API
   * 모두 이미지에 역할/가중치를 붙일 수단이 없어 순서와 텍스트 라벨이 유일한
   * 구분자다.
   */
  characters: GenerateCharacter[];
  /** 합성 렌더의 각 마네킹이 어느 캐릭터이고 화면 어디에 있는지. */
  figures: PromptFigure[];
  poseRenderImage: ReferenceImage;
  /** The chosen style's sample picture, sent as [IMAGE N+2]; absent for the character's own style. */
  styleImage?: ReferenceImage;
  /** 내 그림체: the member's own pictures, sent in the place of `styleImage`. */
  styleImages?: ReferenceImage[];
  /** Optional shared image for composition only, sent after the pose and any style reference. */
  compositionImage?: ReferenceImage;
  /** Back pictures of characters the scene shows from behind, sent last. */
  viewImages?: { characterIndex: number; view: "back"; image: ReferenceImage }[];
  pose: PoseState;
  extraPrompt?: string;
  /** Checked pre-generation analysis (QA-02). Absent: flag off or analysis failed. */
  sceneAnalysis?: SceneAnalysis | null;
  /** Server-computed body/head facing block (PRE_ANALYSIS_MODE=facing); used only without sceneAnalysis. */
  sceneFacing?: SceneFacing | null;
  /** Per-request API key supplied by the user (My Page). Falls back to env. */
  apiKey?: string;
  /** Output size in pixels + aspect label. */
  size: { w: number; h: number; aspect: string };
};

export type GenerateResult = {
  buffer: Buffer;
  mime: string;
  prompt: string;
  model: string;
  usage?: GenerationUsage | null;
  requestId?: string | null;
};

export type Provider = "google" | "openai";

/**
 * Providers accepted for new generations. Gemini was removed from the product
 * on 2026-11-16; its adapter and type remain for existing rows (history,
 * audit records and quality retries of older generations).
 */
export const GENERATION_PROVIDER: Provider = "openai";
export function isActiveProvider(value: unknown): value is Provider {
  return value === GENERATION_PROVIDER;
}

/** User-facing display names for each provider (used in UI labels/tags). */
export const PROVIDER_LABELS: Record<Provider, string> = {
  google: "Google Gemini",
  openai: "OpenAI",
};

/**
 * 캐릭터 그림 한 장의 입력. mode가 없으면 사진 한 장을 다듬는 옛 작업이다.
 * create: 고른 내용으로 새로 그린다(referenceImage 없음, images는 선택). views: 앞 그림으로 옆·뒤를 한 장에 그린다.
 */
export type ConceptInput = ModelCallContext & {
  characterMeta: CharacterMeta;
  characterName: string;
  referenceImage?: ReferenceImage;
  mode?: "create" | "views";
  /** create only, in prompt order. */
  images?: { role: "style" | "outfit" | "mood"; image: ReferenceImage }[];
  extraPrompt?: string;
  apiKey?: string;
  size: { w: number; h: number; aspect: string };
};

export interface GenerateAdapter {
  readonly id: Provider;
  generate(input: GenerateInput): Promise<GenerateResult>;
  generateConcept(input: ConceptInput): Promise<GenerateResult>;
}
