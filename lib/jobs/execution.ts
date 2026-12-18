import { serverSupabase } from "@/lib/supabase/server";

/**
 * One active execution per generation (supabase/bootstrap/0023). Every function is a single
 * database call that rechecks ownership under the row lock; none of them fails or refunds a
 * job, which stays with markFailed (0022).
 */

/** One queue attempt is cut off at 15 minutes (QSTASH_ATTEMPT_TIMEOUT); the lease outlives it. */
export const EXECUTION_LEASE_SECONDS = 16 * 60;
/** A reserved upload is small; after this the reservation is checked by recovery. */
export const RESULT_RESERVE_SECONDS = 5 * 60;
/** After a confirmed upload only the completion write is left; a redelivery may take over soon. */
export const RESULT_STORED_SECONDS = 60;

export type ExecutionOutcome =
  | "claimed" | "active" | "recover" | "uncertain" | "released" | "blocked" | "finished" | "missing" | "queued";

/** What completion needs after the paid request, kept so recovery never repeats the request. */
export type ExecutionOutput = { model: string; prompt: string; bytes: number; sha256: string };

export type ExecutionClaim = {
  outcome: ExecutionOutcome;
  executionId: string | null;
  resultPath: string | null;
  output: ExecutionOutput | null;
};

function parseOutput(value: unknown): ExecutionOutput | null {
  if (!value || typeof value !== "object") return null;
  const { model, prompt, bytes, sha256 } = value as Record<string, unknown>;
  if (typeof model !== "string" || typeof prompt !== "string" || typeof bytes !== "number" || typeof sha256 !== "string") return null;
  return { model, prompt, bytes, sha256 };
}

export async function claimExecution(
  generationId: string,
  options: { adoptLegacy?: boolean; recoverOnly?: boolean } = {},
): Promise<ExecutionClaim> {
  const { data, error } = await serverSupabase().rpc("claim_generation_execution", {
    p_generation: generationId,
    p_lease_seconds: EXECUTION_LEASE_SECONDS,
    p_adopt_legacy: options.adoptLegacy === true,
    p_recover_only: options.recoverOnly === true,
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as
    { outcome?: string; execution_id?: string | null; result_path?: string | null; output?: unknown } | null;
  if (!row?.outcome) throw new Error("claim_generation_execution returned no outcome");
  return {
    outcome: row.outcome as ExecutionOutcome,
    executionId: row.execution_id ?? null,
    resultPath: row.result_path ?? null,
    output: parseOutput(row.output),
  };
}

async function flag(name: string, params: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await serverSupabase().rpc(name, params);
  if (error) throw error;
  return data === true;
}

/** Commits the intent to send the paid request. False: this execution lost the job. */
export function beginSubmission(generationId: string, executionId: string): Promise<boolean> {
  return flag("begin_generation_submission", {
    p_generation: generationId, p_execution: executionId, p_lease_seconds: EXECUTION_LEASE_SECONDS,
  });
}

/** Returns a job that never reached the paid request to queued, for the queue's retry. */
export function releaseExecution(generationId: string, executionId: string): Promise<boolean> {
  return flag("release_generation_execution", { p_generation: generationId, p_execution: executionId });
}

export function reserveResult(generationId: string, executionId: string, path: string, output: ExecutionOutput): Promise<boolean> {
  return flag("reserve_generation_result", {
    p_generation: generationId, p_execution: executionId, p_path: path, p_output: output, p_lease_seconds: RESULT_RESERVE_SECONDS,
  });
}

export async function confirmResult(generationId: string, executionId: string, path: string): Promise<"stored" | "done" | "stale"> {
  const { data, error } = await serverSupabase().rpc("confirm_generation_result", {
    p_generation: generationId, p_execution: executionId, p_path: path, p_lease_seconds: RESULT_STORED_SECONDS,
  });
  if (error) throw error;
  return data === "stored" || data === "done" ? data : "stale";
}

/** Only after a confirmed storage failure: the job can then be failed with the same execution. */
export function releaseResult(generationId: string, executionId: string, path: string): Promise<boolean> {
  return flag("release_generation_result", { p_generation: generationId, p_execution: executionId, p_path: path });
}

export async function recoveryCandidates(): Promise<string[]> {
  const { data, error } = await serverSupabase().rpc("generation_recovery_candidates");
  if (error) throw error;
  return ((data ?? []) as { id: string }[]).map((row) => row.id);
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
