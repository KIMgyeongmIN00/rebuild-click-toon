import type { ErrorArea } from "./sanitize";

/**
 * Single source of truth for which handled failures leave for the error collector.
 * Key: the exact scope passed to logFailure (lib/server/log.ts). Value: the fixed labels sent.
 * A scope that is not listed is written to the Worker log only.
 *
 * Listed: a member's money, credits or accepted job may be left in a wrong state, or a paid
 * action could not start. Not listed: failed reads, best-effort cleanup, and anything an
 * unauthenticated caller can trigger at will (it would use up the per-minute budget).
 */
export const REPORTED_FAILURES: ReadonlyMap<string, { area: ErrorArea; operation: string }> = new Map([
  // Payment. "rejected" and "auto refund" are never retried by PayApp: someone has to look.
  ["payapp/orders", { area: "payment", operation: "payment.order" }],
  ["payapp/feedback complete rejected", { area: "payment", operation: "payment.complete_rejected" }],
  ["payapp/feedback complete failed", { area: "payment", operation: "payment.complete" }],
  ["payapp/feedback request check failed", { area: "payment", operation: "payment.request_check" }],
  ["payapp/feedback paid after leaving", { area: "payment", operation: "payment.paid_after_leaving" }],
  ["payapp/feedback notice record failed", { area: "payment", operation: "payment.notice_record" }],
  ["payapp/feedback cancel failed", { area: "payment", operation: "payment.cancel" }],
  ["payapp/feedback auto refund failed", { area: "payment", operation: "payment.auto_refund" }],

  // Accepting a generation.
  ["generate enqueue", { area: "generation", operation: "generation.enqueue" }],
  ["characters/from-concept", { area: "generation", operation: "generation.enqueue_concept" }],
  ["generations/:id/retry", { area: "generation", operation: "generation.enqueue_retry" }],

  // Running and publishing jobs.
  ["jobs dispatch publish failed", { area: "queue", operation: "qstash.dispatch" }],
  ["jobs dispatch markFailed failed", { area: "queue", operation: "qstash.dispatch_fail_atomic" }],
  ["jobs run claim failed", { area: "queue", operation: "generation.claim" }],
  ["jobs run generation failed", { area: "queue", operation: "generation.run" }],
  ["jobs run markFailed failed", { area: "queue", operation: "generation.fail_atomic" }],
  ["jobs run markDone failed after a successful generation", { area: "queue", operation: "generation.complete" }],
  ["jobs run markDone failed after a stored result", { area: "queue", operation: "generation.complete" }],
  ["jobs run recovery failed", { area: "queue", operation: "generation.recover" }],
  ["jobs recovery sweep", { area: "queue", operation: "generation.sweep" }],
  ["jobs run release failed", { area: "queue", operation: "generation.release" }],
  ["jobs run orphan result cleanup", { area: "queue", operation: "generation.cleanup" }],
  ["jobs publish failed", { area: "queue", operation: "qstash.publish" }],
  ["jobs publish retry not recorded", { area: "queue", operation: "qstash.retry_record" }],
  ["jobs publish markFailed failed", { area: "queue", operation: "qstash.fail_atomic" }],
  ["jobs publish not recorded", { area: "queue", operation: "qstash.record" }],
  ["jobs publish after accept failed", { area: "queue", operation: "qstash.after_accept" }],
  ["jobs/publish recovery", { area: "queue", operation: "qstash.recover" }],
  ["jobs/publish outbox", { area: "queue", operation: "qstash.outbox" }],
  ["jobs/failed record", { area: "queue", operation: "qstash.callback" }],
  ["jobs run provider outcome unknown", { area: "queue", operation: "generation.outcome_unknown" }],
  ["jobs/reap stuck jobs", { area: "queue", operation: "generation.stuck" }],
  ["jobs/reap", { area: "queue", operation: "generation.reap" }],
]);
