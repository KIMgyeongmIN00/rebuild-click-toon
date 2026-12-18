// Server only (Cloudflare Worker entry). Never import from app or component code.

/**
 * Wraps the Worker's fetch handler. With reporting off (the default: no SENTRY_ENABLED, DSN
 * or environment on `env`) requests go straight to the app and the SDK module is never run.
 */
import { reportingConfig, type ReportingConfig } from "./config";
import { hasErrorSink, setErrorSink } from "./report";
import type { WorkerEnv, WorkerFetch, WorkerOverrides } from "./worker-sdk";

export function workerReportingConfig(env: WorkerEnv | undefined): ReportingConfig | null {
  return reportingConfig({
    enabled: env?.SENTRY_ENABLED, dsn: env?.SENTRY_DSN,
    environment: env?.SENTRY_ENVIRONMENT, release: env?.SENTRY_RELEASE,
  });
}

export function withErrorReporting<H extends { fetch: WorkerFetch }>(handler: H, overrides: WorkerOverrides = {}): H {
  const original: WorkerFetch = (request, env, ctx) => handler.fetch(request, env, ctx);
  // One wrapper per isolate, however many requests arrive while the SDK module loads.
  let instrumented: Promise<WorkerFetch | null> | undefined;
  const load = () => instrumented ??= import("./worker-sdk").then((sdk) => {
    if (!hasErrorSink()) setErrorSink(sdk.sink);
    return sdk.instrument(original, workerReportingConfig, overrides);
  }).catch(() => null); // A broken reporter must not take the app down with it.
  return {
    ...handler,
    async fetch(request: Request, env: WorkerEnv, ctx: unknown) {
      if (!workerReportingConfig(env)) return original(request, env, ctx);
      return ((await load()) ?? original)(request, env, ctx);
    },
  };
}
