/**
 * Error reporting is off unless every switch is set. Shared by the browser and the Worker,
 * and kept free of the SDK so the browser's first bundle pays only for this check.
 */
export type ReportingConfig = { dsn: string; environment: ReportingEnvironment; release?: string };
export type ReportingSource = { enabled?: unknown; dsn?: unknown; environment?: unknown; release?: unknown };

export const REPORTING_ENVIRONMENTS = ["production", "preview", "development", "test"] as const;
export type ReportingEnvironment = (typeof REPORTING_ENVIRONMENTS)[number];

const RELEASE = /^[A-Za-z0-9][A-Za-z0-9._+@-]{0,63}$/;

/** A DSN is a public ingestion address: https, or http only for a loopback test collector. */
function validDsn(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    return !!url.username && /^\/\d+$/.test(url.pathname) &&
      (url.protocol === "https:" || (url.protocol === "http:" && loopback));
  } catch { return false; }
}

/** null (send nothing, load nothing) unless enabled is exactly "true" with a DSN and a known environment. */
export function reportingConfig(source: ReportingSource): ReportingConfig | null {
  if (source.enabled !== "true" || !validDsn(source.dsn)) return null;
  const environment = REPORTING_ENVIRONMENTS.find((name) => name === source.environment);
  if (!environment) return null;
  const release = typeof source.release === "string" && RELEASE.test(source.release) ? source.release : undefined;
  return { dsn: source.dsn, environment, ...(release ? { release } : {}) };
}

/**
 * Browser reports need an explicit yes. Unlike analytics there is no default for visitors
 * in Korea: no answer and "denied" both send nothing, and a later "denied" stops sending.
 */
export function consentAllowsErrorReports(consent: unknown): boolean {
  return consent === "granted";
}
