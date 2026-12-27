// Runs before hydration (Next's client instrumentation file). Error reporting stays out of
// the first bundle: the SDK is fetched only when this build has a DSN and collection is allowed,
// by the same rule as analytics (an explicit yes, or a visitor in Korea who has not opted out).
import { analyticsConsented, CONSENT_EVENT } from "@/lib/analytics/consent";
import { reportingConfig } from "@/lib/observability/config";

const config = reportingConfig({
  enabled: process.env.NEXT_PUBLIC_SENTRY_ENABLED,
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT,
  release: process.env.NEXT_PUBLIC_SENTRY_RELEASE,
});

let requested = false;
function startWhenAllowed() {
  if (!config || requested || !analyticsConsented()) return;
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
