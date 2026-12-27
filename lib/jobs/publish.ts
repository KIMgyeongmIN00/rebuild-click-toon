import { markFailed } from "@/lib/generation/finalize";
import { logFailure } from "@/lib/server/log";
import { serverSupabase } from "@/lib/supabase/server";
import { DISPATCH_FAILED_MESSAGE } from "./dispatch";
import { publishGenerationMessage } from "./qstash";

/**
 * Outbox publisher (supabase/bootstrap/0023). The request route and the periodic publisher
 * both lease rows with claim_generation_publish, so a job is published by one of them at a
 * time. Only jobs accepted with a publish mode are leased: rows written before 0023 and demo
 * rows are never published here.
 */

/** How long a sent message may wait to start before it is published again (next round). */
export const DELIVERY_WINDOW_SECONDS = 5 * 60;
const PUBLISH_LEASE_SECONDS = 60;
/**
 * 30s, 1, 2, 4 and 8 minutes after each failed publish. The sixth failure ends the job (0023),
 * so a queue outage of about 15 minutes loses nothing; a job never sent is reaped at 20 minutes.
 */
export const publishRetrySeconds = (attempts: number) => Math.min(480, 30 * 2 ** Math.max(0, attempts - 1));

type Lease = { outbox_id: string; generation_id: string; lease_token: string; publish_round: number; attempts: number };
export type PublishSummary = { published: number; deferred: number; failed: number };

/** A short class for the outbox row; the error itself goes to the log, never to the table. */
function errorClass(error: unknown): string {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === "number") return status === 429 ? "rate_limited" : status >= 500 ? "queue_unavailable" : "queue_rejected";
  return "publish_error";
}

export async function publishDueGenerations(
  origin: string,
  options: { generationId?: string; limit?: number } = {},
): Promise<PublishSummary> {
  const sb = serverSupabase();
  const { data, error } = await sb.rpc("claim_generation_publish", {
    p_generation: options.generationId ?? null, p_limit: options.limit ?? 10, p_lease_seconds: PUBLISH_LEASE_SECONDS,
  });
  if (error) throw error;
  const summary: PublishSummary = { published: 0, deferred: 0, failed: 0 };
  for (const lease of (data ?? []) as Lease[]) {
    const generationId = lease.generation_id;
    let messageId: string;
    try {
      messageId = await publishGenerationMessage(origin, generationId, lease.publish_round);
    } catch (publishError) {
      // The queue may still have accepted it. The same round is published again later and
      // deduplicated; a duplicate delivery is stopped by the execution lease.
      logFailure("jobs publish failed", publishError, { generationId, attempts: lease.attempts });
      const retry = await sb.rpc("retry_generation_publish", {
        p_outbox: lease.outbox_id, p_token: lease.lease_token, p_error: errorClass(publishError), p_retry_seconds: publishRetrySeconds(lease.attempts),
      });
      if (retry.error) {
        // The publish lease expires by itself and the row is leased again.
        logFailure("jobs publish retry not recorded", retry.error, { generationId });
        summary.deferred += 1;
      } else if (retry.data === "exhausted") {
        summary.failed += 1;
        try {
          await markFailed(generationId, DISPATCH_FAILED_MESSAGE);
        } catch (finalizeError) {
          // The reaper fails and refunds jobs that never started.
          logFailure("jobs publish markFailed failed", finalizeError, { generationId });
        }
      } else {
        summary.deferred += 1;
      }
      continue;
    }
    const finish = await sb.rpc("finish_generation_publish", {
      p_outbox: lease.outbox_id, p_token: lease.lease_token, p_message_id: messageId, p_delivery_seconds: DELIVERY_WINDOW_SECONDS,
    });
    // Not recorded: the row stays pending and the same round is published again (deduplicated).
    if (finish.error) logFailure("jobs publish not recorded", finish.error, { generationId });
    if (finish.error || finish.data !== true) summary.deferred += 1;
    else summary.published += 1;
  }
  return summary;
}

/**
 * Publishes a job the database just accepted. The job is committed with its publish mode, so a
 * failure here is not a failed generation: the periodic publisher sends it later and the member
 * keeps the accepted id.
 */
export async function publishAcceptedGeneration(origin: string, generationId: string): Promise<void> {
  try {
    await publishDueGenerations(origin, { generationId, limit: 1 });
  } catch (error) {
    logFailure("jobs publish after accept failed", error, { generationId });
  }
}
