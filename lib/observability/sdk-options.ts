/**
 * SDK settings shared by the browser and the Worker: collect nothing by default, add back
 * only error capture, and pass every event through the allowlist twice (before queueing and
 * again on the way to the transport).
 */
import type { ExhaustiveDataCollection, Integration } from "@sentry/core";
import type { ReportingConfig } from "./config";
import type { NormalizedReport } from "./report";
import { createBudget, restrictEnvelope, sanitizeEvent, type ReportingRuntime } from "./sanitize";

// v11 collects all of these unless told otherwise. `satisfies` fails the type check when a
// newer SDK adds a category, so a new default cannot switch itself on unnoticed.
export const NO_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: false, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
} satisfies ExhaustiveDataCollection;

type Hooks = {
  runtime: ReportingRuntime;
  /** Asked for every event, so withdrawing consent stops sending without a reload. */
  allowed?: () => boolean;
  /** Events per minute. */
  budget?: number;
};

type HookClient = { on(hook: "beforeEnvelope", callback: (envelope: unknown) => void): unknown };

export function wireAllowlistIntegration(config: ReportingConfig, runtime: ReportingRuntime): Integration {
  return {
    name: "ClicktoonWireAllowlist",
    setup(client) {
      (client as unknown as HookClient).on("beforeEnvelope", (envelope) => {
        // A filter that fails must not let the original through: empty the envelope.
        try { restrictEnvelope(envelope, config, runtime); }
        catch { if (Array.isArray(envelope)) { envelope[0] = {}; envelope[1] = []; } }
      });
    },
  };
}

export function hardenedOptions(config: ReportingConfig, hooks: Hooks) {
  const withinBudget = createBudget(hooks.budget ?? 30, 60_000);
  return {
    dsn: config.dsn,
    environment: config.environment,
    ...(config.release ? { release: config.release } : {}),
    // No default integrations: no breadcrumbs, request data, sessions, console capture,
    // outgoing-request headers or AI tracing. Callers add error capture explicitly.
    defaultIntegrations: false as const,
    dataCollection: NO_DATA_COLLECTION,
    sendClientReports: false,
    maxBreadcrumbs: 0,
    beforeBreadcrumb: () => null,
    tracePropagationTargets: [],
    enableLogs: false,
    beforeSend: (event: unknown) => {
      try {
        if (hooks.allowed && !hooks.allowed()) return null;
        const safe = sanitizeEvent(event, config, hooks.runtime);
        if (!safe || !withinBudget()) return null;
        return safe as never;
      } catch { return null; }
    },
  };
}

type Scope = { setTags(tags: Record<string, string>): unknown; setLevel(level: "warning" | "error"): unknown; setFingerprint(fingerprint: string[]): unknown };
type CaptureApi = {
  withScope(callback: (scope: Scope) => void): unknown;
  captureException(error: unknown, hint?: { mechanism?: { type: string; handled: boolean } }): unknown;
  captureEvent(event: { exception: { values: Array<{ type: string; mechanism: { type: string; handled: boolean } }> } }): unknown;
};

/** Turns a validated report into an SDK capture. Shared by the browser and Worker sinks. */
export function captureReport(sdk: CaptureApi, report: NormalizedReport): void {
  const mechanism = { type: "report", handled: report.handled };
  sdk.withScope((scope) => {
    scope.setTags(report.tags);
    scope.setLevel(report.level);
    scope.setFingerprint(["{{ default }}", report.tags.area, report.tags.operation, report.tags.code ?? "none"]);
    if (report.error) sdk.captureException(report.error, { mechanism });
    else sdk.captureEvent({ exception: { values: [{ type: "HandledFailure", mechanism }] } });
  });
}
