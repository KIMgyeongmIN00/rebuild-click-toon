// Server only. One OpenAI text embedding call, without retries.
import OpenAI from "openai";
import { EMBEDDING_MODEL_DEFAULT } from "@/lib/providers/models";
import { trackOpenAICall } from "@/lib/server/ai-call-tracking";

export const EMBEDDING_DIMENSIONS = 1536;

export function isEmbeddingVector(value: unknown): value is number[] {
  return Array.isArray(value) && value.length === EMBEDDING_DIMENSIONS &&
    Array.from(value).every((entry) => typeof entry === "number" && Number.isFinite(entry)) &&
    value.some((entry) => entry !== 0);
}

type EmbeddingAuditContext = Pick<Parameters<typeof trackOpenAICall>[0], "generationId" | "traceId" | "writeEvent"> & {
  operation: "rag_query_embedding" | "rag_backfill_embedding" | "rag_index_embedding"
    | "photo_pose_query_embedding" | "pose_example_index_embedding" | "pose_example_seed_embedding";
  sourceKind?: string;
};

export async function embedSceneSummary(
  text: string, { sourceKind, ...audit }: EmbeddingAuditContext, signal?: AbortSignal,
): Promise<{ vector: number[]; tokens: number | null }> {
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0, timeout: 8_000 });
  const result = await trackOpenAICall({
    ...audit, model: EMBEDDING_MODEL_DEFAULT, input: { texts: [text], sourceKind },
  }, () => client.embeddings.create({
    model: EMBEDDING_MODEL_DEFAULT,
    input: text,
    dimensions: EMBEDDING_DIMENSIONS,
    encoding_format: "float",
  }, { signal }));
  const vector = result.data[0]?.embedding;
  if (!isEmbeddingVector(vector)) throw new Error("invalid visual embedding");
  const tokens = result.usage?.total_tokens;
  return { vector, tokens: Number.isSafeInteger(tokens) && tokens >= 0 ? tokens : null };
}
