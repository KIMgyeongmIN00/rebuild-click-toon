import { reportHandledError } from "../observability/report";

// Only stable operation names cross the reporting boundary. Never forward context or raw errors.
const queueOperations = new Map([
  ["jobs run claim failed", "generation.claim"],
  ["jobs run generation failed", "generation.run"],
  ["jobs run markFailed failed", "generation.fail_atomic"],
  ["jobs run markDone failed after a successful generation", "generation.complete"],
  ["jobs run markDone failed after a stored result", "generation.complete"],
  ["jobs run recovery failed", "generation.recover"],
  ["jobs recovery sweep", "generation.sweep"],
  ["jobs run release failed", "generation.release"],
  ["jobs run orphan result cleanup", "generation.cleanup"],
  ["jobs publish failed", "qstash.publish"],
  ["jobs publish retry not recorded", "qstash.retry_record"],
  ["jobs publish markFailed failed", "qstash.fail_atomic"],
  ["jobs publish not recorded", "qstash.record"],
  ["jobs publish after accept failed", "qstash.after_accept"],
  ["jobs/publish recovery", "qstash.recover"],
  ["jobs/publish outbox", "qstash.outbox"],
  ["jobs/failed record", "qstash.callback"],
  ["jobs/reap", "generation.reap"],
]);

// Server only. Developer-facing failure logs. Users never see this text: screens
// take their copy from lib/ui/friendly-error.ts.
const REDACTIONS: [RegExp, string][] = [
  [/\b(postgres(?:ql)?):\/\/\S+/g, "$1://[redacted]"],
  [/data:[^;,\s]+;base64,[A-Za-z0-9+/=]+/g, "[data-url]"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[token]"],
  [/\b(?:sk|pk|sb|whsec)[-_][A-Za-z0-9_*-]{8,}/g, "[key]"],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]"],
  [/(https?:\/\/[^\s?"']+)\?[^\s"']+/g, "$1?[query]"],
  [/[A-Za-z0-9+/]{200,}={0,2}/g, "[base64]"],
];
const MESSAGE_LIMIT = 500;

export function redact(text: string): string {
  return REDACTIONS.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), text).slice(0, MESSAGE_LIMIT);
}

type Fields = Record<string, unknown>;
const scalar = (value: unknown) => (typeof value === "string" || typeof value === "number" ? value : undefined);

/** Name, redacted message and provider/DB identifiers. Never the whole error object. */
export function describeError(error: unknown, depth = 0): Fields {
  if (error === null || typeof error !== "object") return { message: redact(String(error)) };
  const info = error as Fields;
  // Zod messages list the failing paths, without the received values.
  const issues = Array.isArray(info.issues) ? (info.issues as { path?: unknown[]; message?: string }[]) : null;
  const message = issues
    ? issues.slice(0, 5).map((issue) => `${issue.path?.join(".") || "(root)"}: ${issue.message ?? ""}`).join("; ")
    : typeof info.message === "string" ? info.message : "";
  const out: Fields = { message: redact(message) };
  const name = scalar(info.name);
  const status = scalar(info.status);
  const code = scalar(info.code);
  const requestId = scalar(info.request_id ?? info.requestID);
  if (name !== undefined) out.name = name;
  if (status !== undefined) out.status = status;
  if (code !== undefined) out.code = code;
  if (requestId !== undefined) out.requestId = requestId;
  if (depth === 0) {
    if (typeof info.stack === "string") out.at = info.stack.split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 4).map((line) => redact(line.trim()));
    if (info.cause) out.cause = describeError(info.cause, 1);
  }
  return out;
}

/** One line per failure, searchable by scope and by the ids in `context`. */
export function logFailure(scope: string, error: unknown, context: Record<string, unknown> = {}): void {
  const operation = queueOperations.get(scope);
  if (operation) reportHandledError({ area: "queue", operation });
  console.error(`[${scope}]`, { ...context, error: describeError(error) });
}
