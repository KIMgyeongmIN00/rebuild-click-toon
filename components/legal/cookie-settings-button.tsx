"use client";

import { useEffect, useState } from "react";
import { analyticsConsented, CONSENT_EVENT, writeConsent } from "@/lib/analytics/consent";

/** Turns the optional analytics on or off at any time (cookie policy page). */
export function CookieSettingsButton() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    const sync = () => setOn(analyticsConsented());
    sync();
    window.addEventListener(CONSENT_EVENT, sync);
    return () => window.removeEventListener(CONSENT_EVENT, sync);
  }, []);
  if (on === null) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-[var(--surface)] p-4 text-sm">
      <span>이용 통계(선택): <b>{on ? "사용 중" : "꺼짐"}</b></span>
      <button type="button" onClick={() => writeConsent(on ? "denied" : "granted")}
        className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs font-semibold hover:border-[var(--accent)]/60">
        {on ? "이용 통계 끄기" : "이용 통계 켜기"}
      </button>
    </div>
  );
}
