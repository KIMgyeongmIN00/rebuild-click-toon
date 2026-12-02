import { markFailed } from "@/lib/generation/finalize";
import type { JobQueue } from "./queue";

/** Stored on a job whose publish failed; read back by friendlyGenerationFailure as busy. */
export const DISPATCH_FAILED_MESSAGE = "작업 큐 전달 실패 — 생성을 시작하지 못함";

/**
 * Publishes a job the database already committed (and charged). If the queue
 * refuses it, nothing will ever run the job, and the member would be blocked by
 * GENERATION_IN_PROGRESS until the reaper: fail it now, which also refunds it.
 * Returns false then, so the route can answer with an error.
 *
 * If the publish did reach the queue despite the error (e.g. a lost response),
 * the delivery finds the job failed and skips it: no double run, no stuck row.
 */
export async function dispatchGeneration(queue: JobQueue, generationId: string, isDemo = false): Promise<boolean> {
  try {
    await queue.enqueue({ generationId });
    return true;
  } catch (error) {
    console.error("[jobs dispatch] publish failed", { generationId, error: error instanceof Error ? error.message : String(error) });
    try {
      await markFailed(generationId, DISPATCH_FAILED_MESSAGE, isDemo);
    } catch (finalizeError) {
      // The reaper fails and refunds jobs that never started.
      console.error("[jobs dispatch] markFailed failed", { generationId, finalizeError });
    }
    return false;
  }
}
