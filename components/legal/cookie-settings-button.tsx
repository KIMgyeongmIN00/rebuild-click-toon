"use client";

import { useEffect, useState } from "react";
import { analyticsConsented, CONSENT_EVENT, writeConsent } from "@/lib/analytics/consent";
import { Button } from "@/components/ui/button";

/** Turns the optional analytics and browser error reports on or off at any time (cookie policy page). */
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
    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-[var(--surface)] p-4 text-sm">
      <span>이용 통계와 오류 수집(선택): <b>{on ? "사용 중" : "꺼짐"}</b></span>
      <Button variant="outline" size="sm" type="button" onClick={() => writeConsent(on ? "denied" : "granted")}
        className="bg-[var(--background)]">
        {on ? "끄기" : "켜기"}
      </Button>
    </div>
  );
}
