import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";

const token = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable();
const auditSchema = z.object({
  provider: z.enum(["openai", "google"]),
  model: z.string().min(1).max(200),
  requestId: z.string().max(200).nullable(),
  durationMs: z.number().int().min(0).max(2147483647),
  usage: z.object({
    inputTextTokens: token, inputImageTokens: token,
    outputTextTokens: token, outputImageTokens: token, totalTokens: token,
  }).nullable(),
});

/** Called only after HMAC verification; rejects unknown and malformed metadata. */
export async function recordProviderAudit(generationId: string, input: unknown) {
  const parsed = auditSchema.safeParse(input);
  if (!parsed.success) throw new Error("Invalid provider audit metadata");
  const { provider, model, requestId, durationMs, usage } = parsed.data;
  const { error } = await serverSupabase().from("generation_provider_audit").upsert({
    generation_id: generationId, provider, model, provider_request_id: requestId,
    duration_ms: durationMs,
    input_text_tokens: usage?.inputTextTokens ?? null,
    input_image_tokens: usage?.inputImageTokens ?? null,
    output_text_tokens: usage?.outputTextTokens ?? null,
    output_image_tokens: usage?.outputImageTokens ?? null,
    total_tokens: usage?.totalTokens ?? null,
  }, { onConflict: "generation_id", ignoreDuplicates: true });
  if (error) throw error;
}
