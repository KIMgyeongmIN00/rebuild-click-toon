// Runs before hydration (Next's client instrumentation file). Error reporting stays out of
// the first bundle: the SDK is fetched only when this build has a DSN and the visitor said yes.
import { CONSENT_EVENT, readConsent } from "@/lib/analytics/consent";
import { consentAllowsErrorReports, reportingConfig } from "@/lib/observability/config";

const config = reportingConfig({
  enabled: process.env.NEXT_PUBLIC_SENTRY_ENABLED,
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT,
  release: process.env.NEXT_PUBLIC_SENTRY_RELEASE,
});

let requested = false;
function startWhenAllowed() {
  if (!config || requested || !consentAllowsErrorReports(readConsent())) return;
  requested = true;
  void import("@/lib/observability/browser")
    .then((module) => { module.startBrowserErrorReporting(config); })
    .catch(() => undefined);
}

if (config) {
  try {
    startWhenAllowed();
    window.addEventListener(CONSENT_EVENT, startWhenAllowed);
  } catch { /* Reporting must never stop the page from starting. */ }
}
