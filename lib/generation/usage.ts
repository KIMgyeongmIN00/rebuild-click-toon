/** Provider-reported counts only. Null means the provider did not report a value. */
export type GenerationUsage = {
  inputTextTokens: number | null;
  inputImageTokens: number | null;
  outputTextTokens: number | null;
  outputImageTokens: number | null;
  totalTokens: number | null;
};

type ModalityCount = { modality?: string; tokenCount?: number };
const count = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

function modality(items: ModalityCount[] | undefined, name: string): number | null {
  const matches = items?.filter((item) => item.modality === name) ?? [];
  if (!matches.length || matches.some((item) => count(item.tokenCount) === null)) return null;
  return matches.reduce((sum, item) => sum + (item.tokenCount ?? 0), 0);
}

export function openAIUsage(usage: {
  input_tokens_details?: { text_tokens?: number; image_tokens?: number };
  output_tokens_details?: { text_tokens?: number; image_tokens?: number };
  output_tokens?: number;
  total_tokens?: number;
} | undefined): GenerationUsage | null {
  if (!usage) return null;
  return {
    inputTextTokens: count(usage.input_tokens_details?.text_tokens),
    inputImageTokens: count(usage.input_tokens_details?.image_tokens),
    outputTextTokens: count(usage.output_tokens_details?.text_tokens),
    outputImageTokens: count(usage.output_tokens_details?.image_tokens ?? usage.output_tokens),
    totalTokens: count(usage.total_tokens),
  };
}

export function geminiUsage(usage: {
  promptTokensDetails?: ModalityCount[];
  candidatesTokensDetails?: ModalityCount[];
  totalTokenCount?: number;
} | undefined): GenerationUsage | null {
  if (!usage) return null;
  return {
    inputTextTokens: modality(usage.promptTokensDetails, "TEXT"),
    inputImageTokens: modality(usage.promptTokensDetails, "IMAGE"),
    outputTextTokens: modality(usage.candidatesTokensDetails, "TEXT"),
    outputImageTokens: modality(usage.candidatesTokensDetails, "IMAGE"),
    totalTokens: count(usage.totalTokenCount),
  };
}
