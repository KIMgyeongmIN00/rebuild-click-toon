"use client";

import { isDemoUi } from "@/lib/demo-client";
import { analyticsEnabled, analyticsEnvironment, analyticsPage, isInternalUser, mixpanelHost } from "./config";
import { validProperties, type EventFor, type EventProperties } from "./events";
import { analyticsConsented } from "./consent";

type Mixpanel = (typeof import("mixpanel-browser/dist/mixpanel-core.cjs"))["default"];

/** Set once the SDK has been fetched and initialized. It stays out of the first bundle. */
let sdk: Mixpanel | null = null;
let loading = false;
/** Calls made before the SDK arrived, in order. */
let waiting: ((mixpanel: Mixpanel) => void)[] = [];
let userId: string | null = null;

/** Fetches the SDK only for a build that collects analytics and a visitor who allows it. */
async function load() {
  if (sdk || loading) return;
  loading = true;
  try {
    // The core build: no session recorder, which is never used here.
    const { default: mixpanel } = await import("mixpanel-browser/dist/mixpanel-core.cjs");
    // The answer may have changed while it was on its way.
    if (!analyticsConsented()) return;
    mixpanel.init(process.env.NEXT_PUBLIC_MIXPANEL_TOKEN!, {
      api_host: mixpanelHost(),
      autocapture: false,
      track_pageview: false,
      record_sessions_percent: 0,
      record_heatmap_data: false,
      record_canvas: false,
      remote_settings_mode: "disabled",
      persistence: "localStorage",
      save_referrer: false,
      store_google: false,
      skip_first_touch_marketing: true,
      ip: false,
      property_blacklist: ["$current_url", "$referrer", "$initial_referrer", "$initial_referring_domain"],
    });
    const persisted = mixpanel.get_property("$user_id");
    userId = typeof persisted === "string" ? persisted : null;
    sdk = mixpanel;
    for (const run of waiting) run(mixpanel);
  } catch { /* Blocked or offline: these events are lost, the next call tries again. */ }
  finally { waiting = []; loading = false; }
}

/** Runs now, or in order once the SDK is here. Analytics must not interrupt authentication or product actions. */
function withSdk(run: (mixpanel: Mixpanel) => void) {
  const safely = (mixpanel: Mixpanel) => { try { run(mixpanel); } catch { /* blocked storage or network */ } };
  if (sdk) safely(sdk); else waiting.push(safely);
}

/** Whether analytics may run now; starts fetching the SDK when it may. */
export function initAnalytics() {
  if (typeof window === "undefined" || !analyticsEnabled()) return false;
  // No analytics without consent (overseas visitors opt in; anyone can opt out).
  if (!analyticsConsented()) {
    waiting = [];
    try { sdk?.opt_out_tracking(); } catch { /* ignore */ }
    return false;
  }
  if (sdk) { try { if (sdk.has_opted_out_tracking()) sdk.opt_in_tracking(); } catch { /* ignore */ } }
  else void load();
  return true;
}

export function trackLoginStarted(method: "google" | "password") {
  if (!initAnalytics()) return;
  try { sessionStorage.setItem("clicktoon:login-pending", String(Date.now())); } catch { /* Optional correlation. */ }
  track("login_started", { method });
}

export function identifyAnalytics(nextUserId: string | null) {
  if (!initAnalytics()) return;
  withSdk((mixpanel) => {
    if (userId && nextUserId !== userId) mixpanel.reset();
    userId = nextUserId;
    if (nextUserId) mixpanel.identify(nextUserId);
  });
}

export function track<E extends EventFor<"browser">>(name: E, properties: EventProperties<E>) {
  if (!initAnalytics()) return;
  const safe = validProperties(name, properties);
  if (!safe) return;
  // Read now: by the time a waiting event is sent the visitor may be on another page.
  const seen = {
    page: analyticsPage(window.location.pathname),
    is_demo: isDemoUi(),
    is_pose_debug: new URLSearchParams(window.location.search).get("poseDebug") === "1",
    // Seconds, as Mixpanel expects; it stamps events sent right away itself.
    ...(sdk ? {} : { time: Date.now() / 1000 }),
  };
  withSdk((mixpanel) => mixpanel.track(name, {
    ...safe,
    schema_version: 1,
    environment: analyticsEnvironment(),
    source: "browser",
    ...seen,
    is_authenticated: !!userId,
    is_internal: isInternalUser(userId),
  }));
}
