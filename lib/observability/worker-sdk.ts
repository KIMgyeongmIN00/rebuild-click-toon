// Server only (Cloudflare Worker entry). Never import from app or component code.

/**
 * The part of the Worker wrapper that touches the SDK. worker.ts imports it lazily, on the
 * first request that has reporting switched on, so a Worker with reporting off never runs it.
 */
import { captureEvent, captureException, dedupeIntegration, withScope, withSentry, type CloudflareOptions } from "@sentry/cloudflare";
import type { ReportingConfig } from "./config";
import type { NormalizedReport } from "./report";
import { captureReport, hardenedOptions, wireAllowlistIntegration } from "./sdk-options";

export type WorkerEnv = Record<string, unknown>;
export type WorkerFetch = (request: Request, env: WorkerEnv, ctx: unknown) => Response | Promise<Response>;
export type WorkerOverrides = { transport?: CloudflareOptions["transport"] };

export function workerOptions(config: ReportingConfig, overrides: WorkerOverrides = {}): CloudflareOptions {
  return {
    ...hardenedOptions(config, { runtime: "worker", budget: 60 }),
    integrations: [dedupeIntegration(), wireAllowlistIntegration(config, "worker")],
    ...(overrides.transport ? { transport: overrides.transport } : {}),
  };
}

/** Wraps `fetch` with the SDK. `configFor` is asked per request; callers only route here when it is set. */
export function instrument(fetch: WorkerFetch, configFor: (env: WorkerEnv) => ReportingConfig | null, overrides: WorkerOverrides = {}): WorkerFetch {
  // A fresh object: the SDK instruments the handler it is given.
  const wrapped = withSentry((env: WorkerEnv) => workerOptions(configFor(env)!, overrides), { fetch } as never) as unknown as { fetch: WorkerFetch };
  return (request, env, ctx) => wrapped.fetch(request, env, ctx);
}

export function sink(report: NormalizedReport): void {
  captureReport({ withScope, captureException, captureEvent }, report);
}
