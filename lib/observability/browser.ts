"use client";

/**
 * Loaded on demand by instrumentation-client.ts, only after the visitor allowed it and the
 * build has a DSN. Starts the browser SDK once and installs the report sink.
 */
// Named imports only: passing the whole namespace around would bundle Replay, tracing and feedback.
import { captureEvent, captureException, dedupeIntegration, globalHandlersIntegration, init, withScope, type BrowserOptions } from "@sentry/browser";
import { readConsent } from "@/lib/analytics/consent";
import { consentAllowsErrorReports, type ReportingConfig } from "./config";
import { setErrorSink } from "./report";
import { captureReport, hardenedOptions, wireAllowlistIntegration } from "./sdk-options";

type Overrides = { transport?: BrowserOptions["transport"] };

let started = false;

/** Returns true the first time it starts the SDK, false on every later call. */
export function startBrowserErrorReporting(config: ReportingConfig, overrides: Overrides = {}): boolean {
  if (started) return false;
  started = true;
  init({
    ...hardenedOptions(config, { runtime: "browser", allowed: () => consentAllowsErrorReports(readConsent()), budget: 10 }),
    integrations: [
      globalHandlersIntegration({ onerror: true, onunhandledrejection: true }),
      dedupeIntegration(),
      wireAllowlistIntegration(config, "browser"),
    ],
    ...(overrides.transport ? { transport: overrides.transport } : {}),
  });
  setErrorSink((report) => captureReport({ withScope, captureException, captureEvent }, report));
  return true;
}
