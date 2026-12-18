import { createHash } from "node:crypto";
import { analyticsEnabled, analyticsEnvironment, isInternalUser, mixpanelHost } from "./config";
import { validProperties, type EventFor, type EventProperties } from "./events";
import { serverSupabase } from "@/lib/supabase/server";

// The visitor's analytics choice is kept on the account (user_metadata.analytics_consent,
// written by components/cookie-consent.tsx) so jobs without a request can honour it.
// A job cannot infer region. CookieConsent syncs the local policy (including Korea) to the account.
// Check each delivery so revocation does not wait for every Worker isolate to expire a cached grant.
async function consentAllows(userId: string): Promise<boolean> {
  try {
    const { data, error } = await serverSupabase().auth.admin.getUserById(userId);
    return !error && data.user?.user_metadata?.analytics_consent === true;
  } catch { return false; }
}

type Context = { userId: string; eventKey: string; isDemo?: boolean; occurredAt?: string };

/** Await in jobs; route handlers may schedule this using Next's after(). No retries/outbox. */
export async function trackServer<E extends EventFor<"server">>(name: E, properties: EventProperties<E>, context: Context) {
  if (!analyticsEnabled()) return;
  if (!(await consentAllows(context.userId))) return;
  try {
    const safe = validProperties(name, properties);
    if (!safe) return;
    const response = await fetch(`${mixpanelHost()}/track?ip=0&verbose=1`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(1500),
      body: JSON.stringify([{
        event: name,
        properties: {
          ...safe,
          token: process.env.NEXT_PUBLIC_MIXPANEL_TOKEN,
          distinct_id: context.userId,
          $user_id: context.userId,
          $insert_id: createHash("sha256").update(`${name}:${context.eventKey}`).digest("hex").slice(0, 32),
          time: Math.floor((context.occurredAt ? Date.parse(context.occurredAt) : Date.now()) / 1000),
          schema_version: 1,
          environment: analyticsEnvironment(),
          source: "server",
          is_authenticated: true,
          is_internal: isInternalUser(context.userId),
          is_demo: context.isDemo ?? false,
        },
      }]),
    });
    const result = await response.json();
    if (!response.ok || result.status !== 1) console.warn("[analytics] delivery rejected", name);
  } catch { console.warn("[analytics] delivery unavailable", name); }
}
