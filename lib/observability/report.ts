/**
 * The one call the rest of the app uses to report an error it handled itself (caught, then
 * answered 200 or retried), plus the hook for errors Next reports. No SDK import: the Worker
 * entry or the browser loader installs a sink, and until one exists reports are dropped.
 */
import { ERROR_AREAS, isRoutePattern, isSlug, type ErrorArea } from "./sanitize";

export type { ErrorArea };

export type ErrorReport = {
  /** Which part of the product failed. */
  area: ErrorArea;
  /** Stable lowercase name of the step, e.g. "qstash.redeliver". Never an id or user text. */
  operation: string;
  /** Stable failure code, e.g. "publish_timeout". */
  code?: string;
  /** HTTP status the caller answered with (200 when it handled the failure and acknowledged). */
  status?: number;
  level?: "warning" | "error";
  /** Only the class name and stack frames are used. The message is never sent. */
  error?: unknown;
  /** Route pattern such as "/api/jobs/[kind]", never a concrete path. */
  route?: string;
  method?: string;
  /** false for errors nobody caught (set by the Next request-error hook). Default true. */
  handled?: boolean;
};

/** What a sink receives: validated labels only, plus the original error for its stack. */
export type NormalizedReport = {
  tags: Record<string, string>;
  level: "warning" | "error";
  handled: boolean;
  error?: Error;
};
export type ErrorSink = (report: NormalizedReport) => void;

const SINK = Symbol.for("clicktoon.observability.sink");
type SinkHost = { [SINK]?: ErrorSink };

/** Stored on globalThis: the Worker entry and the Next server are separate bundles of this module. */
export function setErrorSink(sink: ErrorSink | null): void {
  const host = globalThis as SinkHost;
  if (sink) host[SINK] = sink; else delete host[SINK];
}
export function hasErrorSink(): boolean { return typeof (globalThis as SinkHost)[SINK] === "function"; }

export function normalizeReport(report: ErrorReport): NormalizedReport | null {
  if (!report || !(ERROR_AREAS as readonly string[]).includes(report.area) || !isSlug(report.operation)) return null;
  if (report.code !== undefined && !isSlug(report.code)) return null;
  const handled = report.handled !== false;
  const tags: Record<string, string> = { area: report.area, operation: report.operation, handled: handled ? "yes" : "no" };
  if (report.code) tags.code = report.code;
  if (typeof report.status === "number" && Number.isInteger(report.status) && report.status >= 100 && report.status <= 599) tags.status = String(report.status);
  if (isRoutePattern(report.route)) tags.route = report.route;
  if (typeof report.method === "string") tags.method = report.method.toUpperCase();
  return {
    tags, handled,
    level: report.level === "warning" ? "warning" : "error",
    ...(report.error instanceof Error ? { error: report.error } : {}),
  };
}

/**
 * Reports a handled failure. Returns true when a sink took it, false when it was dropped
 * (reporting off, no consent, or a label that is not a stable lowercase name). Never throws
 * and never awaits: safe on any path, including ones that go on to answer 200.
 */
export function reportHandledError(report: ErrorReport): boolean {
  try {
    const sink = (globalThis as SinkHost)[SINK];
    if (typeof sink !== "function") return false;
    const normalized = normalizeReport(report);
    if (!normalized) return false;
    sink(normalized);
    return true;
  } catch { return false; }
}

type RequestInfo = { method?: string };
type RequestErrorContext = { routePath?: string; routeType?: string };

/** For Next's onRequestError: an uncaught error in a route, page, action or proxy. */
export function reportRequestError(error: unknown, request: RequestInfo, context: RequestErrorContext): boolean {
  return reportHandledError({
    area: "request",
    operation: isSlug(context?.routeType) ? context.routeType : "unknown",
    status: 500,
    error,
    route: context?.routePath,
    method: request?.method,
    handled: false,
  });
}
