/**
 * The only shapes that may leave for the error collector. Events are rebuilt field by field
 * from this allowlist, so anything the SDK or a caller attaches that is not named here
 * (messages, request data, breadcrumbs, user, extra, contexts, URLs) is never sent.
 * Free of the SDK: plain objects in, plain objects out.
 */
import type { ReportingConfig } from "./config";

export const ERROR_AREAS = ["generation", "queue", "payment", "storage", "auth", "rag", "provider", "request", "client"] as const;
export type ErrorArea = (typeof ERROR_AREAS)[number];
export type ReportingRuntime = "browser" | "worker";

const SLUG = /^[a-z0-9][a-z0-9_.:-]{0,63}$/;
const TYPE_NAME = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/;
// Route patterns such as /api/generations/[id]; a concrete path with an id in it is not accepted
// by callers (see report.ts), this only bounds the characters.
const ROUTE = /^\/[A-Za-z0-9_\-./[\]()@]{0,127}$/;
const FUNCTION_NAME = /^[A-Za-z0-9_$.<>[\]#*/ -]{1,128}$/;
const PATH_SEGMENT = /^[A-Za-z0-9_\-.[\]()@~+]{1,96}$/;
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const LEVELS = ["fatal", "error", "warning", "info"];
const DEFAULT_GROUPING = "{{ default }}";

export function isSlug(value: unknown): value is string { return typeof value === "string" && SLUG.test(value); }
export function isRoutePattern(value: unknown): value is string { return typeof value === "string" && ROUTE.test(value); }
/** A class name set in code ("TypeError", "QuotaError"); anything else becomes "Error". */
export function safeTypeName(value: unknown): string { return typeof value === "string" && TYPE_NAME.test(value) ? value : "Error"; }

const TAGS: Record<string, (value: string) => boolean> = {
  area: (value) => (ERROR_AREAS as readonly string[]).includes(value),
  operation: (value) => SLUG.test(value),
  code: (value) => SLUG.test(value),
  status: (value) => /^[1-5]\d\d$/.test(value),
  route: (value) => ROUTE.test(value),
  route_type: (value) => SLUG.test(value),
  method: (value) => METHODS.includes(value),
  handled: (value) => value === "yes" || value === "no",
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function safeTags(input: unknown): Record<string, string> {
  const tags: Record<string, string> = {};
  const source = record(input);
  if (!source) return tags;
  for (const key of Object.keys(TAGS)) {
    const raw = source[key];
    const value = typeof raw === "number" || typeof raw === "boolean" ? String(raw) : raw;
    if (typeof value === "string" && TAGS[key](value)) tags[key] = value;
  }
  return tags;
}

/** Keeps the last three path segments: enough to name a chunk, never a host, query or home folder. */
function safeFilename(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  const path = value.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "").split(/[?#]/)[0];
  const segments = path.split("/").filter(Boolean).slice(-3);
  if (!segments.length || !segments.every((segment) => PATH_SEGMENT.test(segment))) return undefined;
  return segments.join("/");
}

function safeInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 1e8 ? value : undefined;
}

function safeFrame(input: unknown) {
  const frame = record(input);
  if (!frame) return null;
  const filename = safeFilename(frame.filename);
  const fn = typeof frame.function === "string" && FUNCTION_NAME.test(frame.function) ? frame.function : undefined;
  if (!filename && !fn) return null;
  const lineno = safeInteger(frame.lineno);
  const colno = safeInteger(frame.colno);
  return {
    ...(filename ? { filename } : {}), ...(fn ? { function: fn } : {}),
    ...(lineno !== undefined ? { lineno } : {}), ...(colno !== undefined ? { colno } : {}),
    ...(typeof frame.in_app === "boolean" ? { in_app: frame.in_app } : {}),
  };
}

function safeException(input: unknown, title: string | undefined) {
  const exception = record(input);
  if (!exception) return null;
  const mechanism = record(exception.mechanism);
  const frames = record(exception.stacktrace)?.frames;
  const safeFrames = Array.isArray(frames) ? frames.slice(-50).map(safeFrame).filter((frame) => frame !== null) : [];
  return {
    type: safeTypeName(exception.type),
    // Never the thrown message. Only a label rebuilt from validated tags.
    ...(title ? { value: title } : {}),
    mechanism: {
      type: isSlug(mechanism?.type) ? mechanism.type : "generic",
      handled: mechanism?.handled !== false,
    },
    ...(safeFrames.length ? { stacktrace: { frames: safeFrames } } : {}),
  };
}

/**
 * Returns the event that may be sent, or null to drop it. Message-only events are dropped:
 * a message is free text. Running it twice gives the same result.
 */
export function sanitizeEvent(input: unknown, config: ReportingConfig, runtime: ReportingRuntime): Record<string, unknown> | null {
  const event = record(input);
  // Transactions, replays, feedback and the like carry a type; errors do not.
  if (!event || event.type !== undefined) return null;
  const values = record(event.exception)?.values;
  if (!Array.isArray(values) || !values.length) return null;
  const tags = safeTags(event.tags);
  const title = tags.area && tags.operation ? `${tags.area}/${tags.operation}${tags.code ? ` (${tags.code})` : ""}` : undefined;
  // The SDK lists a chain cause-first; the last entry is the error that was reported.
  const exception = safeException(values[values.length - 1], title);
  if (!exception) return null;
  const sdk = record(event.sdk);
  const fingerprint = Array.isArray(event.fingerprint)
    ? event.fingerprint.filter((part): part is string => part === DEFAULT_GROUPING || isSlug(part)).slice(0, 6) : [];
  return {
    ...(typeof event.event_id === "string" && /^[0-9a-f]{32}$/.test(event.event_id) ? { event_id: event.event_id } : {}),
    ...(typeof event.timestamp === "number" && Number.isFinite(event.timestamp) ? { timestamp: event.timestamp } : {}),
    platform: "javascript",
    level: typeof event.level === "string" && LEVELS.includes(event.level) ? event.level : "error",
    environment: config.environment,
    ...(config.release ? { release: config.release } : {}),
    exception: { values: [exception] },
    tags: { ...tags, runtime },
    ...(fingerprint.length ? { fingerprint } : {}),
    sdk: {
      ...(typeof sdk?.name === "string" && SLUG.test(sdk.name) ? { name: sdk.name } : {}),
      ...(typeof sdk?.version === "string" && /^[0-9A-Za-z.+-]{1,32}$/.test(sdk.version) ? { version: sdk.version } : {}),
      // Tell the collector not to derive the visitor's address from the connection.
      settings: { infer_ip: "never" },
    },
  };
}

/**
 * Last check before the transport: only error events pass, each sanitized again, under a
 * rebuilt header. Mutates the envelope in place (the SDK hands the same array to the transport).
 */
export function restrictEnvelope(envelope: unknown, config: ReportingConfig, runtime: ReportingRuntime): void {
  if (!Array.isArray(envelope)) return;
  const header = record(envelope[0]);
  const sdk = record(header?.sdk);
  const items: unknown[] = [];
  for (const item of Array.isArray(envelope[1]) ? envelope[1] : []) {
    if (!Array.isArray(item) || record(item[0])?.type !== "event") continue;
    let safe: Record<string, unknown> | null = null;
    try { safe = sanitizeEvent(item[1], config, runtime); } catch { safe = null; }
    if (safe) items.push([{ type: "event" }, safe]);
  }
  const first = items[0] as [unknown, Record<string, unknown>] | undefined;
  envelope[0] = {
    ...(first && typeof first[1].event_id === "string" ? { event_id: first[1].event_id } : {}),
    ...(typeof header?.sent_at === "string" && /^[0-9TZ:.-]{20,30}$/.test(header.sent_at) ? { sent_at: header.sent_at } : {}),
    ...(typeof sdk?.name === "string" && SLUG.test(sdk.name) && typeof sdk.version === "string" && /^[0-9A-Za-z.+-]{1,32}$/.test(sdk.version)
      ? { sdk: { name: sdk.name, version: sdk.version } } : {}),
  };
  envelope[1] = items;
}

/** At most `limit` events per `windowMs`, so a failing loop cannot flood the collector. */
export function createBudget(limit: number, windowMs: number, now: () => number = Date.now) {
  let windowStart = now();
  let used = 0;
  return () => {
    const time = now();
    if (time - windowStart >= windowMs) { windowStart = time; used = 0; }
    if (used >= limit) return false;
    used += 1;
    return true;
  };
}
