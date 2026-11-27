import { serverSupabase } from "@/lib/supabase/server";

/** The usage block of an OpenAI Responses API answer (only the fields we keep). */
type ResponseUsage = {
  input_tokens?: number;
  output_tokens?: number;
  input_tokens_details?: { cached_tokens?: number } | null;
  output_tokens_details?: { reasoning_tokens?: number } | null;
} | null | undefined;
export type ReferencePoseCall = { id?: string | null; usage?: ResponseUsage } | null;

const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
const requestId = (value: unknown) => typeof value === "string" && value.length <= 200 ? value : null;

function columns(prefix: "observe" | "estimate", call: ReferencePoseCall) {
  const usage = call?.usage ?? null;
  return {
    [`${prefix}_request_id`]: requestId(call?.id),
    [`${prefix}_input_tokens`]: count(usage?.input_tokens),
    [`${prefix}_cached_tokens`]: count(usage?.input_tokens_details?.cached_tokens),
    [`${prefix}_output_tokens`]: count(usage?.output_tokens),
    [`${prefix}_reasoning_tokens`]: count(usage?.output_tokens_details?.reasoning_tokens),
  };
}

/**
 * Stores the token usage of one photo pose analysis for cost tracking. Never throws:
 * a failed write is logged and the analysis answer is returned as usual.
 */
export async function recordReferencePoseUsage(input: {
  owner: string; model: string; outcome: "ok" | "no_person" | "no_pose" | "error";
  people: number | null; durationMs: number; observe: ReferencePoseCall; estimate: ReferencePoseCall;
}) {
  try {
    const { error } = await serverSupabase().from("reference_pose_usage").insert({
      owner: input.owner, model: input.model.slice(0, 200), outcome: input.outcome,
      people: input.people, duration_ms: Math.max(0, Math.round(input.durationMs)),
      ...columns("observe", input.observe), ...columns("estimate", input.estimate),
    });
    if (error) console.error("[reference-pose] usage not recorded", error.message);
  } catch (error) {
    console.error("[reference-pose] usage not recorded", error instanceof Error ? error.message : String(error));
  }
}
