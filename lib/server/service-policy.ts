import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { DEFAULT_POLICY, type ServicePolicy } from "@/lib/service-policy";
import { logFailure } from "@/lib/server/log";

// Server only. Display values; charging and limits are decided inside the database functions.
const schema = z.object({ freeGenerations: z.number().int().nonnegative(), freeReturnHours: z.number().int().positive() });
const KEEP_MS = 60_000;
const WAIT_MS = 500;

let kept: { value: ServicePolicy; until: number } | null = null;

/** The live policy, kept for a minute. A slow or failed read gives the last known values and never throws. */
export async function readServicePolicy(): Promise<ServicePolicy> {
  if (kept && kept.until > Date.now()) return kept.value;
  try {
    const { data, error } = await serverSupabase().rpc("public_service_policy").abortSignal(AbortSignal.timeout(WAIT_MS));
    if (error) throw error;
    kept = { value: schema.parse(data), until: Date.now() + KEEP_MS };
    return kept.value;
  } catch (error) {
    logFailure("service-policy", error);
    const value = kept?.value ?? DEFAULT_POLICY;
    kept = { value, until: Date.now() + KEEP_MS };
    return value;
  }
}
