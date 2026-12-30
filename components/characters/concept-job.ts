"use client";
import { track } from "@/lib/analytics/browser";
import { GENERATION_PROVIDER } from "@/lib/providers/types";
import { FRIENDLY, FriendlyError, friendlyGenerationFailure, friendlyResponseError } from "@/lib/ui/friendly-error";

export type ConceptResult = { url: string; retryRemaining: number };

/** Sends the form to from-concept. Throws a FriendlyError the screen can show as it is. */
export async function startConcept(form: FormData): Promise<{ characterId: string; generationId: string }> {
  form.set("provider", GENERATION_PROVIDER);
  track("generation_requested", { kind: "concept", provider: GENERATION_PROVIDER, figure_count: 1, aspect: form.get("mode") === "views" ? "4:3" : "3:4", render_mode: "color" });
  let response: Response;
  try {
    response = await fetch("/api/characters/from-concept", { method: "POST", body: form });
  } catch (error) {
    track("generation_request_failed", { kind: "concept", stage: "capture_or_network" });
    throw error;
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    track("generation_request_failed", { kind: "concept", stage: "http", status: response.status });
    throw new FriendlyError(json.code === "QUOTA_EXCEEDED" ? FRIENDLY.quotaConcept : friendlyResponseError("generation", response.status, json.code));
  }
  track("character_created", { mode: "concept", storage: "server" });
  window.dispatchEvent(new Event("clicktoon:hourly-usage"));
  return { characterId: json.character.id, generationId: json.generationId };
}

/** Waits about five minutes. Null: still running; it finishes in the background. */
export async function waitForConcept(id: string, signal: AbortSignal): Promise<ConceptResult | null> {
  for (let i = 0; i < 120; i++) {
    const response = await fetch(`/api/generations/${id}`, { cache: "no-store", signal });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new FriendlyError(friendlyResponseError("generation", response.status, json.code));
    if (json.generation?.status === "done" && json.result_url) return { url: json.result_url, retryRemaining: json.retryRemaining ?? 0 };
    if (json.generation?.status === "failed") throw new FriendlyError(friendlyGenerationFailure(json.generation.error_message));
    await new Promise((resolve) => setTimeout(resolve, 2500));
    signal.throwIfAborted();
  }
  return null;
}
