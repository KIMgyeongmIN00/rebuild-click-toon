"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import { Toaster } from "sonner";
import { SessionSync } from "./session-sync";
import { AnalyticsProvider } from "./analytics-provider";
import { GoogleTag } from "./google-tag";
import { CookieConsent } from "./cookie-consent";

// www에는 앱 세션과 동의 처리용 API가 없다.
export function AppServices() {
  const segment = useSelectedLayoutSegment();
  if (segment === "landing" || segment === "/_not-found" || segment === "_not-found") return null;

  return (
    <>
      <SessionSync />
      <AnalyticsProvider />
      <GoogleTag />
      <CookieConsent />
      <Toaster theme="light" position="bottom-right" richColors style={{ fontFamily: "inherit" }} />
    </>
  );
}
