// Server only. Keep provider payloads out of the audit table.
import { createHash, randomUUID } from "node:crypto";
import { logFailure } from "./log";

export type AiOperation =
  | "image_generation" | "concept_generation" | "scene_analysis"
  | "rag_query_embedding" | "rag_backfill_analysis" | "rag_backfill_embedding"
  | "rag_index_analysis" | "rag_index_embedding"
  | "reference_pose_observe" | "reference_pose_estimate"
  | "photo_pose_query_embedding" | "pose_example_index_embedding" | "pose_example_seed_embedding";
type Input = {
  texts?: string[];
  images?: { bytes: number; role: string }[];
  exampleCount?: number;
  width?: number;
  height?: number;
  quality?: string;
  background?: string;
  sourceKind?: string;
};
type Counts = ReturnType<typeof tokenCounts>;
export type AiCallEvent = Counts & {
  id: string;
  trace_id: string;
  generation_id: string | null;
  operation: AiOperation;
  provider: "openai";
  model: string;
  status: "ok" | "error";
  occurred_at: string;
  duration_ms: number;
  provider_request_id: string | null;
  cost_usd: number | null;
  rate_version: string | null;
  input_meta: object;
  output_meta: object;
  error_code: string | null;
};
export type AiCallWriter = (row: AiCallEvent) => Promise<void>;
export type AiCallContext = { generationId?: string; traceId?: string; writeEvent?: AiCallWriter };
type TrackOptions = AiCallContext & { operation: AiOperation; model: string; input?: Input };

const RATE_VERSION = "openai-standard-2026-12-07";
const IMAGE_MODEL = /^gpt-image-2(?:\.[56]-(?:sunburst|flare))?(?:-\d{4}-\d{2}-\d{2})?$/;
const TERRA_MODEL = /^gpt-6\.1-terra(?:-\d{4}-\d{2}-\d{2})?$/;
const IMAGE_ROLES = [
  "character_reference", "pose_render", "style_reference", "rag_reference",
  "reference_photo", "reference_image", "pose_photo", "source_image", "backfill_image", "backfill_source", "index_image",
];

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => value !== null && typeof value === "object" ? value as Fields : {};
const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
const allowed = (value: unknown, values: readonly string[]) =>
  typeof value === "string" && values.includes(value) ? value : null;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const textMeta = (value: string) => ({ bytes: Buffer.byteLength(value, "utf8"), sha256: hash(value) });
const modelId = (value: unknown) =>
  typeof value === "string" && /^[a-z0-9][a-z0-9_.:-]{0,119}$/i.test(value) ? value : null;
const requestId = (value: unknown) =>
  typeof value === "string" && /^(req|resp)_[a-z0-9_-]{1,120}$/i.test(value) ? value : null;

function tokenCounts(raw: unknown, image: boolean) {
  const usage = fields(raw);
  const input = fields(usage.input_tokens_details);
  const output = fields(usage.output_tokens_details);
  return {
    input_tokens: count(usage.input_tokens ?? usage.prompt_tokens ?? (usage.output_tokens === undefined ? usage.total_tokens : undefined)),
    output_tokens: count(usage.output_tokens),
    cached_input_tokens: count(input.cached_tokens),
    cache_write_input_tokens: count(input.cache_write_tokens),
    reasoning_tokens: count(output.reasoning_tokens),
    input_text_tokens: count(input.text_tokens),
    input_image_tokens: count(input.image_tokens),
    output_text_tokens: count(output.text_tokens),
    output_image_tokens: count(output.image_tokens ?? (image ? usage.output_tokens : undefined)),
    total_tokens: count(usage.total_tokens),
  };
}

function imageFormatMeta(response: Fields) {
  const size = typeof response.size === "string" && /^(\d{1,5})x(\d{1,5})$/.exec(response.size);
  return {
    width: size ? Number(size[1]) : null,
    height: size ? Number(size[2]) : null,
    format: allowed(response.output_format, ["png", "jpeg", "webp", "svg", "gif"]),
    background: allowed(response.background, ["opaque", "transparent", "auto"]),
  };
}

function inputMeta(input: Input = {}) {
  return {
    texts: input.texts?.map(textMeta) ?? [],
    images: input.images?.map(({ bytes, role }) => ({ bytes: count(bytes), role: allowed(role, IMAGE_ROLES) ?? "image" })) ?? [],
    example_count: count(input.exampleCount),
    width: count(input.width),
    height: count(input.height),
    quality: allowed(input.quality, ["low", "medium", "high", "xhigh", "max", "auto"]),
    background: allowed(input.background, ["auto", "opaque", "transparent", "white"]),
    source_kind: allowed(input.sourceKind, ["result", "ref", "render", "saved", "pose", "pose_thumb", "pose-thumb", "production", "experiment", "demo", "pose_example", "seed"]),
  };
}

function outputMeta(response: Fields, image: boolean) {
  const rows = Array.isArray(response.data) ? response.data : null;
  const text = typeof response.output_text === "string" ? textMeta(response.output_text) : null;
  if (image) {
    return { type: "image", count: rows?.length ?? null, ...imageFormatMeta(response) };
  }
  if (rows) {
    const vector = fields(rows[0]).embedding;
    return { type: "embedding", count: rows.length, dimensions: Array.isArray(vector) ? vector.length : null };
  }
  return {
    type: "structured_text", text,
    status: allowed(response.status, ["completed", "incomplete", "failed", "cancelled", "in_progress", "queued"]),
  };
}

/** Returns a cost only when the metered dimensions and applicable rates are known. */
function estimateUsd(model: string, usage: Counts, rawUsage: unknown) {
  const {
    input_tokens: input, output_tokens: output, cached_input_tokens: cache,
    cache_write_input_tokens: writes, input_text_tokens: text, input_image_tokens: images,
    output_image_tokens: imageOut, total_tokens: total,
  } = usage;
  if (model === "text-embedding-3-small") {
    const embeddingTokens = input ?? total;
    return embeddingTokens === null ? null : embeddingTokens * 0.02 / 1e6;
  }
  if (TERRA_MODEL.test(model) && input !== null && output !== null) {
    const regular = input - (cache ?? 0) - (writes ?? 0);
    if (regular < 0) return null;
    const inputMultiplier = input > 272_000 ? 2 : 1;
    const outputMultiplier = input > 272_000 ? 1.5 : 1;
    return ((regular + (cache ?? 0) * 0.05 + (writes ?? 0) * 1.25) * inputMultiplier + output * 5 * outputMultiplier) / 1e6;
  }
  if (!IMAGE_MODEL.test(model) || text === null || images === null || imageOut === null) return null;
  if (input !== null && input !== text + images) return null;
  const details = fields(fields(rawUsage).input_tokens_details);
  const cachedDetails = fields(details.cached_tokens_details);
  const textHit = count(cachedDetails.text_tokens ?? details.cached_text_tokens) ?? (images === 0 ? cache : null);
  const imageHit = count(cachedDetails.image_tokens ?? details.cached_image_tokens) ?? (text === 0 ? cache : null);
  if ((cache ?? 0) > 0 && (textHit ?? 0) + (imageHit ?? 0) !== cache) return null;
  if ((textHit ?? 0) > text || (imageHit ?? 0) > images) return null;
  return (text * 5 + images * 8 + imageOut * 30 - (textHit ?? 0) * 3.75 - (imageHit ?? 0) * 6) / 1e6;
}

function errorCode(error: unknown) {
  const info = fields(error);
  const status = count(info.status);
  if (status !== null && status >= 400 && status <= 599) return `http_${status}`;
  if (info.name === "AbortError" || info.name === "APIUserAbortError") return "aborted";
  if (info.name === "TimeoutError" || info.name === "APIConnectionTimeoutError") return "timeout";
  return "provider_error";
}

async function insertEvent(event: AiCallEvent) {
  const { serverSupabase } = await import("@/lib/supabase/server");
  const insert = (row: AiCallEvent) => serverSupabase().from("ai_call_events")
    .upsert(row, { onConflict: "id", ignoreDuplicates: true })
    .abortSignal(AbortSignal.timeout(3_000));
  const { error } = await insert(event);
  if (error?.code === "23503" && event.generation_id) {
    // A user may delete the generation while its provider call is in flight.
    const detached = await insert({ ...event, generation_id: null });
    if (detached.error) throw detached.error;
  } else if (error) {
    throw error;
  }
}

async function writeEvent(event: AiCallEvent, writer?: AiCallWriter) {
  const pending = (async () => {
    try {
      await (writer ?? insertEvent)(event);
    } catch (error) {
      // A DB client message can carry connection details, so only the code is logged.
      const { name, code } = (error ?? {}) as { name?: string; code?: string };
      logFailure("ai call audit write failed", { name, code }, { operation: event.operation, eventId: event.id });
    }
  })();
  if (!writer) {
    try {
      const { getCloudflareContext } = await import("@opennextjs/cloudflare");
      getCloudflareContext().ctx.waitUntil(pending);
      return;
    } catch { /* Local development has no Worker execution context. */ }
  }
  await pending;
}

/** Call this inside the retry boundary, once for each provider attempt. */
export async function trackOpenAICall<T>(options: TrackOptions, call: () => Promise<T>): Promise<T> {
  const id = randomUUID();
  const started = Date.now();
  const image = options.operation === "image_generation" || options.operation === "concept_generation";
  const record = async (status: AiCallEvent["status"], value: unknown) => {
    try {
      const response = fields(value);
      const model = (status === "ok" && modelId(response.model)) || modelId(options.model) || "unknown";
      const rawUsage = status === "ok" ? response.usage : null;
      const usage = tokenCounts(rawUsage, image);
      const cost = estimateUsd(model, usage, rawUsage);
      await writeEvent({
        id, trace_id: options.traceId ?? id, generation_id: options.generationId ?? null,
        operation: options.operation, provider: "openai", model, status,
        occurred_at: new Date(started).toISOString(), duration_ms: Math.max(0, Date.now() - started),
        provider_request_id: requestId(response._request_id ?? response.request_id),
        ...usage,
        cost_usd: cost, rate_version: cost === null ? null : RATE_VERSION,
        input_meta: inputMeta(options.input),
        output_meta: status === "ok" ? outputMeta(response, image) : {},
        error_code: status === "error" ? errorCode(value) : null,
      }, options.writeEvent);
    } catch (error) {
      logFailure("ai call audit event creation failed", error, { operation: options.operation, eventId: id });
    }
  };
  let response: T;
  try {
    response = await call();
  } catch (error) {
    await record("error", error);
    throw error;
  }
  await record("ok", response);
  return response;
}
