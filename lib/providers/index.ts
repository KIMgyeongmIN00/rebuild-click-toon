import { openaiAdapter } from "./openai";
import { GenerateAdapter, Provider } from "./types";

// "google" stays a valid Provider value so old rows still read, but it has no adapter.
export const adapters: Partial<Record<Provider, GenerateAdapter>> = {
  openai: openaiAdapter,
};
