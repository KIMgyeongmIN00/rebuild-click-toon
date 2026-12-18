import { markDone, markFailed } from "@/lib/generation/finalize";
import { recordProviderAudit } from "@/lib/generation/provider-audit";
import { runGeneration } from "@/lib/generation/run";
import { logFailure } from "@/lib/server/log";
import { recordGenerationRag } from "@/lib/server/result-feedback";
import { readImage, removeImages } from "@/lib/storage/images";
import { RESULT_BUCKET } from "@/lib/supabase/server";
import {
  beginSubmission, claimExecution, confirmResult, recoveryCandidates, releaseExecution, releaseResult, reserveResult, sha256Hex,
  type ExecutionClaim, type ExecutionOutput,
} from "./execution";

/**
 * A queue delivery under the execution lease (supabase/bootstrap/0023).
 *
 * The paid image request is sent at most once per generation by this path: a second delivery
 * finds the lease held (active), a stored result (recover) or a request whose outcome is
 * unknown (uncertain), and none of those sends the request again. Ending a job is always
 * markFailed with the execution id, so a stale execution cannot fail or refund a newer one.
 *
 * 2xx is answered only after the result or the duty to recover it is in the database;
 * otherwise 5xx asks the queue to deliver again.
 */

/** Read by friendlyGenerationFailure as a timeout. */
export const UNCERTAIN_MESSAGE = "시간 초과 — 이미지 요청 결과를 확인하지 못함";
export const STORE_FAILED_MESSAGE = "결과 저장 실패 — 생성 결과를 저장하지 못함";

// 0022 adds the execution id as the fourth argument of markFailed.
const failExecution = markFailed as (generationId: string, message: string, isDemo?: boolean, attemptId?: string) => Promise<void>;

/** This execution no longer owns the job; another one or a terminal state does. */
class LostExecutionError extends Error {}

export type DeliveryResponse = { status: number; body: Record<string, unknown> };
export type StalledOutcome = "recovered" | "failed_uncertain" | "failed_store" | "released" | "skipped";

/** True: the object is stored with the recorded bytes. False: confirmed missing or different. Throws when unknown. */
async function storedIntact(path: string, expected: ExecutionOutput | null): Promise<boolean> {
  if (!expected) return false;
  const response = await readImage(RESULT_BUCKET, path);
  if (response.status === 404) return false;
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw new Error("Stored result could not be checked");
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  return bytes.byteLength === expected.bytes && (await sha256Hex(bytes)) === expected.sha256;
}

async function discardObject(generationId: string, path: string): Promise<void> {
  const removed = await removeImages(RESULT_BUCKET, [path]);
  if (removed.error) logFailure("jobs run orphan result cleanup", removed.error, { generationId });
}

/**
 * Settles an execution whose lease ended, without a paid request. Throws when the database or
 * storage could not answer, so the caller retries later.
 */
export async function resolveStalledExecution(generationId: string, claim: ExecutionClaim): Promise<StalledOutcome> {
  if (claim.outcome === "released") return "released";
  if (!claim.executionId || (claim.outcome !== "recover" && claim.outcome !== "uncertain")) return "skipped";
  if (claim.outcome === "uncertain") {
    // The user's credits are restored; whether the provider billed the request is a separate check.
    console.warn("[jobs run] provider outcome unknown", { generationId, executionId: claim.executionId });
    await failExecution(generationId, UNCERTAIN_MESSAGE, false, claim.executionId);
    return "failed_uncertain";
  }
  const path = claim.resultPath as string;
  if (await storedIntact(path, claim.output)) {
    const output = claim.output as ExecutionOutput;
    await markDone(generationId, { resultPath: path, model: output.model, prompt: output.prompt });
    console.info("[jobs run] stored result recovered", { generationId, executionId: claim.executionId });
    return "recovered";
  }
  if (await releaseResult(generationId, claim.executionId, path)) {
    await discardObject(generationId, path);
    await failExecution(generationId, STORE_FAILED_MESSAGE, false, claim.executionId);
  }
  return "failed_store";
}

async function runClaimed(generationId: string, executionId: string, retried: number, finalAttempt: boolean): Promise<DeliveryResponse> {
  // Mutated by the hooks below, so kept on an object the compiler does not narrow.
  const state: { phase: "prepare" | "submitted" | "reserved" | "stored"; expected: ExecutionOutput | null } = { phase: "prepare", expected: null };
  let result;
  try {
    result = await runGeneration(generationId, {
      beforeSubmit: async () => {
        if (!await beginSubmission(generationId, executionId)) throw new LostExecutionError();
        state.phase = "submitted";
      },
      beforeStore: async ({ resultPath, model, prompt, bytes }) => {
        const output = { model, prompt, bytes: bytes.byteLength, sha256: await sha256Hex(bytes) };
        if (!await reserveResult(generationId, executionId, resultPath, output)) throw new LostExecutionError();
        state.expected = output;
        state.phase = "reserved";
      },
      storeFailed: async (resultPath) => {
        if (await storedIntact(resultPath, state.expected)) return true;
        if (!await releaseResult(generationId, executionId, resultPath)) throw new LostExecutionError();
        state.phase = "submitted";
        return false;
      },
      afterStore: async (resultPath) => {
        const confirmed = await confirmResult(generationId, executionId, resultPath);
        if (confirmed === "stale") {
          await discardObject(generationId, resultPath);
          throw new LostExecutionError();
        }
        state.phase = "stored";
      },
    });
  } catch (error) {
    if (error instanceof LostExecutionError) {
      console.warn("[jobs run] execution lost its job", { generationId, executionId, phase: state.phase });
      return { status: 200, body: { ok: true, skipped: true, outcome: "lost" } };
    }
    logFailure("jobs run generation failed", error, { generationId, retried, finalAttempt, phase: state.phase });
    // A reservation is recorded: recovery checks the object after the lease ends.
    if (state.phase === "reserved" || state.phase === "stored") return { status: 500, body: { error: "result pending recovery" } };
    if (state.phase === "prepare" && !finalAttempt) {
      // No paid request was sent, so the queue's retry may run the job again.
      try {
        await releaseExecution(generationId, executionId);
      } catch (releaseError) {
        logFailure("jobs run release failed", releaseError, { generationId });
      }
      return { status: 500, body: { error: "generation failed; retrying" } };
    }
    // After the paid request (the provider adapter already retried it) the delivery is not
    // repeated: the job fails once and the charge is restored in the same transaction.
    try {
      await failExecution(generationId, error instanceof Error ? error.message : String(error), false, executionId);
    } catch (finalizeError) {
      logFailure("jobs run markFailed failed", finalizeError, { generationId });
      return { status: 500, body: { error: "failure not recorded" } };
    }
    return { status: 200, body: { ok: false, failed: true } };
  }

  try {
    await markDone(generationId, result);
  } catch (error) {
    // The stored result is recorded with its execution; a redelivery or the publisher
    // completes it without another provider request.
    logFailure("jobs run markDone failed after a stored result", error, { generationId });
    return { status: 500, body: { error: "completion pending recovery" } };
  }
  try {
    await recordProviderAudit(generationId, result.audit);
  } catch {
    console.error("[generation provider audit] write failed", { generationId });
  }
  await recordGenerationRag(generationId, result.audit);
  return { status: 200, body: { ok: true } };
}

export async function runLeasedDelivery(generationId: string, delivery: { retried: number; finalAttempt: boolean }): Promise<DeliveryResponse> {
  let claim: ExecutionClaim;
  try {
    claim = await claimExecution(generationId, { adoptLegacy: delivery.retried > 0 });
  } catch (error) {
    logFailure("jobs run claim failed", error, { generationId });
    return { status: 500, body: { error: "claim failed" } };
  }
  if (claim.outcome === "claimed" && claim.executionId) {
    return runClaimed(generationId, claim.executionId, delivery.retried, delivery.finalAttempt);
  }
  if (claim.outcome === "recover" || claim.outcome === "uncertain") {
    try {
      return { status: 200, body: { ok: true, outcome: await resolveStalledExecution(generationId, claim) } };
    } catch (error) {
      logFailure("jobs run recovery failed", error, { generationId, outcome: claim.outcome });
      return { status: 500, body: { error: "recovery failed" } };
    }
  }
  if (claim.outcome === "blocked") console.warn("[jobs run] demo job refused as a paid run", { generationId });
  return { status: 200, body: { ok: true, skipped: true, outcome: claim.outcome } };
}

/** Periodic sweep: settles every execution whose lease ended. One failure does not stop the rest. */
export async function recoverStalledExecutions(): Promise<{ checked: number; failures: number; outcomes: Record<string, number> }> {
  const ids = await recoveryCandidates();
  const outcomes: Record<string, number> = {};
  let failures = 0;
  for (const id of ids) {
    try {
      const outcome = await resolveStalledExecution(id, await claimExecution(id, { recoverOnly: true }));
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
    } catch (error) {
      failures += 1;
      logFailure("jobs recovery sweep", error, { generationId: id });
    }
  }
  return { checked: ids.length, failures, outcomes };
}
