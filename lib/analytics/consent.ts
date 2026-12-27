"use client";

/**
 * Consent for the optional collection: analytics (Mixpanel) and browser error reports (Sentry). Visitors from abroad
 * (Cloudflare's country header) must opt in through the banner; visitors in Korea are
 * covered by the privacy policy and can opt out in the same banner or on the cookie policy page.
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

function store(value: Consent) {
  try {
    window.localStorage.setItem(CONSENT_KEY, value);
    deniedInMemory = false;
  } catch { deniedInMemory = true; }
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

// What the visitor just pressed, until it is saved on the account (account-consent.ts).
let pending: Consent | null = null;
export function pendingChoice(): Consent | null { return pending; }
export function settleChoice(choice: Consent | null) { if (pending === choice) pending = null; }

// Marks the stored choice as one the account already has, so a later change on another device wins.
const SYNCED_KEY = "clicktoon:cookie-consent-synced";
export function choiceIsSynced(): boolean { return read(SYNCED_KEY) === "1"; }
export function markChoiceSynced(synced: boolean) {
  try {
    if (synced) window.localStorage.setItem(SYNCED_KEY, "1"); else window.localStorage.removeItem(SYNCED_KEY);
  } catch { /* Asked of the account again next visit. */ }
}

/** The visitor pressed a button. Never call this for a remembered or assumed value. */
export function writeConsent(value: Consent) {
  pending = value;
  markChoiceSynced(false);
  store(value);
}

/** This browser follows the signed-in account's stored choice, unless a new one is being saved. */
export function followAccount(value: Consent) {
  if (pending) return;
  markChoiceSynced(true);
  if (readConsent() !== value) store(value);
}

/** Two-letter country, "KR" when unknown (local development has no country header). */
export function readCountry(): string | null { return read(GEO_KEY); }
export function writeCountry(country: string) {
  try { window.localStorage.setItem(GEO_KEY, country); } catch { /* asked again next visit */ }
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

/** Analytics and browser error reports may run: an explicit yes, or no choice yet from a visitor in Korea. */
export function analyticsConsented(): boolean {
  const consent = readConsent();
  if (consent) return consent === "granted";
  return readCountry() === "KR";
}
