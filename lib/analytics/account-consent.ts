"use client";

/**
 * Keeps this browser's analytics choice and the account's copy (user_metadata.analytics_consent,
 * read by lib/analytics/server.ts) in step. A denial stored on the account wins over anything
 * another device remembers or assumes; only pressing "allow" while signed in lifts it.
 */
import { analyticsConsented, choiceIsSynced, followAccount, markChoiceSynced, pendingChoice, readConsent, readCountry, settleChoice } from "./consent";

type Auth = {
  getUser(): Promise<{ data: { user: { user_metadata?: Record<string, unknown> } | null }; error?: { name?: string } | null }>;
  updateUser(attributes: { data: { analytics_consent: boolean | null } }): Promise<{ error: unknown }>;
};

async function sync(auth: Auth) {
  if (!readConsent() && !readCountry()) return;
  const choice = pendingChoice();
  const { data, error } = await auth.getUser();
  if (!data.user) {
    // Signed out: a choice made now is this browser's only, not a later account's.
    if (!error || error.name === "AuthSessionMissingError") settleChoice(choice);
    return;
  }
  const saved = data.user.user_metadata?.analytics_consent;
  if (saved === false && choice !== "granted") {
    settleChoice(choice);
    followAccount("denied");
    return;
  }
  // Allowed again on another device after this browser had followed or saved the denial.
  if (saved === true && !choice && readConsent() === "denied" && choiceIsSynced()) {
    followAccount("granted");
    return;
  }
  // No answer from abroad is "not allowed yet" (null), not a denial.
  const next = analyticsConsented() ? true : readConsent() === "denied" ? false : null;
  if ((saved ?? null) !== next) {
    const updated = await auth.updateUser({ data: { analytics_consent: next } });
    if (updated.error) return; // Still pending: the next sync tries again.
  }
  settleChoice(choice);
  markChoiceSynced(readConsent() !== null);
}

let queue: Promise<void> = Promise.resolve();

/** One at a time: a slow "allow" must not land after a later "deny". */
export function syncAccountConsent(auth: () => Auth): Promise<void> {
  queue = queue.then(() => sync(auth())).catch(() => undefined);
  return queue;
}
