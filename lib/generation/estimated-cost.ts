import type { GenerationUsage } from "./usage";

/** Public standard rates, USD per million tokens. Not an invoice. */
const RATES = {
  "gpt-image-2": { inputTextTokens: 2.5, inputImageTokens: 4, outputTextTokens: null, outputImageTokens: 15 },
  // History only: no adapter calls this model any more, but old generation rows still price against it.
  "gemini-3.1-flash-image-preview": { inputTextTokens: 0.5, inputImageTokens: 0.5, outputTextTokens: 3, outputImageTokens: 60 },
} as const;

export const RATE_VERSION = "public-standard-2026-11-10";

/** Always a partial estimate: token details, thinking, discounts and tax can be unknown. */
export function estimateKnownCostUsd(model: string, usage: GenerationUsage | null): number | null {
  if (!usage || !(model in RATES)) return null;
  const rates = RATES[model as keyof typeof RATES];
  const fields = ["inputTextTokens", "inputImageTokens", "outputTextTokens", "outputImageTokens"] as const;
  let total = 0;
  let used = false;
  for (const field of fields) {
    const tokens = usage[field];
    const rate = rates[field];
    if (tokens !== null && rate !== null) {
      total += tokens * rate / 1_000_000;
      used = true;
    }
  }
  return used ? total : null;
}
