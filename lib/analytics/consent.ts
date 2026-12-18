"use client";

/**
 * Cookie / storage consent for the optional analytics (Mixpanel). Visitors from abroad
 * (Cloudflare's country header) must opt in through the banner; visitors in Korea are
 * covered by the privacy policy and can opt out on the cookie policy page.
 */
export const CONSENT_KEY = "clicktoon:cookie-consent";
const GEO_KEY = "clicktoon:geo";
export const CONSENT_EVENT = "clicktoon:consent";
export type Consent = "granted" | "denied";

function read(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

// A failed write must not leave an earlier grant active for the rest of this visit.
let deniedInMemory = false;

export function readConsent(): Consent | null {
  if (deniedInMemory) return "denied";
  const value = read(CONSENT_KEY);
  return value === "granted" || value === "denied" ? value : null;
}

export function writeConsent(value: Consent) {
  try {
    window.localStorage.setItem(CONSENT_KEY, value);
    deniedInMemory = false;
  } catch { deniedInMemory = true; }
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

/** Two-letter country, "KR" when unknown (local development has no country header). */
export function readCountry(): string | null { return read(GEO_KEY); }
export function writeCountry(country: string) {
  try { window.localStorage.setItem(GEO_KEY, country); } catch { /* asked again next visit */ }
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

/** Analytics may run: an explicit yes, or no choice yet from a visitor in Korea. */
export function analyticsConsented(): boolean {
  const consent = readConsent();
  if (consent) return consent === "granted";
  return readCountry() === "KR";
}
