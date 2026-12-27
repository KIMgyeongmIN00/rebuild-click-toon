import { Client, Receiver } from "@upstash/qstash";
import type { JobQueue, GenerationJob } from "./queue";

/**
 * QStash delivers each job as a signed HTTP request to /api/jobs/run, where
 * the app itself runs the generation. One retry gives two attempts in total,
 * matching the former Trigger.dev task (retry.maxAttempts = 2).
 */
export const QSTASH_MAX_RETRIES = 1;
/**
 * Outbox messages may be delivered more often: behind the execution lease a redelivery never
 * repeats the paid request. The delays (10s, 30s, 90s) end inside the delivery window of
 * lib/jobs/publish.ts, so the queue has given up before the publisher starts a new round.
 * QSTASH_MAX_RETRIES still limits how often a job that failed before the request is run again.
 */
export const QSTASH_OUTBOX_RETRIES = 3;
export const QSTASH_OUTBOX_RETRY_DELAY = "10000 * pow(3, retried)";
/**
 * Per-attempt HTTP timeout. Pinned so two attempts stay well inside the
 * reaper's 150-minute cutoff on every plan (pay-as-you-go would allow 2h).
 */
export const QSTASH_ATTEMPT_TIMEOUT = "15m";
export const QSTASH_RUN_PATH = "/api/jobs/run";
export const QSTASH_REAP_PATH = "/api/jobs/reap";
export const QSTASH_PUBLISH_PATH = "/api/jobs/publish";
export const QSTASH_FAILED_PATH = "/api/jobs/failed";
export const QSTASH_INDEX_PATH = "/api/jobs/index";
export const QSTASH_POSE_EXAMPLE_PATH = "/api/jobs/pose-example";
/** One indexing attempt (image read, analysis, embedding, store) fits well inside this. */
export const QSTASH_INDEX_TIMEOUT = "3m";

type Env = Record<string, string | undefined>;

/**
 * Local development may use the SDK's built-in dev server (QSTASH_DEV=true),
 * which needs no token or keys and is ignored by the SDK in production.
 * Otherwise publishing and verifying both need all three values.
 */
export function qstashConfigured(env: Env = process.env): boolean {
  if (env.QSTASH_DEV === "true" && env.NODE_ENV !== "production") return true;
  return Boolean(env.QSTASH_TOKEN?.trim() && env.QSTASH_CURRENT_SIGNING_KEY?.trim() && env.QSTASH_NEXT_SIGNING_KEY?.trim());
}

/** Off until 0022 and 0023 are applied: the run route then keeps its previous behaviour. */
export function executionLeaseEnabled(env: Env = process.env): boolean {
  return env.GENERATION_EXECUTION_LEASE === "true";
}

/** Outbox publishing republishes jobs, which is only safe behind the execution lease. */
export function outboxPublishEnabled(env: Env = process.env): boolean {
  return executionLeaseEnabled(env) && env.GENERATION_OUTBOX_PUBLISH === "true";
}

/** Reads QSTASH_TOKEN, QSTASH_URL and QSTASH_DEV from the environment. */
export function makeQstashQueue(origin: string): JobQueue {
  return {
    async enqueue(job: GenerationJob) {
      await new Client().publishJSON({
        url: `${origin}${QSTASH_RUN_PATH}`,
        body: { generationId: job.generationId },
        retries: QSTASH_MAX_RETRIES,
        timeout: QSTASH_ATTEMPT_TIMEOUT,
        // The generation UUID is globally unique and stable across retries.
        deduplicationId: `generation-${job.generationId}`,
      });
    },
  };
}

/**
 * Outbox publish (lib/jobs/publish.ts). Round 0 uses the same deduplication key as
 * makeQstashQueue, so a publish repeated after a lost response is dropped by the queue;
 * a later round is a new message for a job whose earlier delivery window ended. The
 * failure callback reports a message the queue gave up on. Returns the message id.
 */
export async function publishGenerationMessage(origin: string, generationId: string, round = 0): Promise<string> {
  const response = await new Client().publishJSON({
    url: `${origin}${QSTASH_RUN_PATH}`,
    body: { generationId },
    retries: QSTASH_OUTBOX_RETRIES,
    retryDelay: QSTASH_OUTBOX_RETRY_DELAY,
    timeout: QSTASH_ATTEMPT_TIMEOUT,
    deduplicationId: round > 0 ? `generation-${generationId}-r${round}` : `generation-${generationId}`,
    failureCallback: `${origin}${QSTASH_FAILED_PATH}`,
  });
  if (!response.messageId) throw new Error("QStash publish returned no message id");
  return response.messageId;
}

/**
 * Verifies the Upstash-Signature JWT, including that it was issued for this
 * exact URL. Signing keys fall back to the dev server's keys when QSTASH_DEV
 * is set outside production.
 */
export async function verifyQstashRequest(input: { signature: string | null; body: string; url: string }): Promise<boolean> {
  if (!input.signature) return false;
  const receiver = new Receiver({
    currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY,
    nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY,
  });
  try {
    return await receiver.verify({ signature: input.signature, body: input.body, url: input.url, clockTolerance: 5 });
  } catch {
    return false;
  }
}

/**
 * Publishes one visual index job (lib/rag/index-queue.ts). QStash does not retry: the job row
 * keeps its own attempts, backoff and lease, and the reaper republishes jobs that were never
 * claimed. The stamp is the DB publish time, so a republish is not deduplicated away.
 */
export async function publishVisualIndexJob(origin: string, jobId: string, stamp: number | string): Promise<void> {
  await new Client().publishJSON({
    url: `${origin}${QSTASH_INDEX_PATH}`,
    body: { jobId },
    retries: 0,
    timeout: QSTASH_INDEX_TIMEOUT,
    deduplicationId: `visual-index-${jobId}-${stamp}`,
  });
}

/**
 * Publishes one pose example job (lib/rag/pose-example-index.ts), separately from the image index
 * job of the same work so neither repeats the other's paid call. Same delivery rules as above.
 */
export async function publishPoseExampleJob(origin: string, jobId: string, stamp: number | string): Promise<void> {
  await new Client().publishJSON({
    url: `${origin}${QSTASH_POSE_EXAMPLE_PATH}`,
    body: { jobId },
    retries: 0,
    timeout: QSTASH_INDEX_TIMEOUT,
    deduplicationId: `pose-example-${jobId}-${stamp}`,
  });
}
