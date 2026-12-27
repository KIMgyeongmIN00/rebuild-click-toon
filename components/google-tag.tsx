"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import { analyticsConsented, CONSENT_EVENT } from "@/lib/analytics/consent";

/** Google Tag Manager container; the GA4 tag (G-N176FWWLC3) is configured inside it. */
const GTM_ID = "GTM-T3LKFQ59";
const PRODUCTION_HOST = "app.clicktoon.site";

/** Loads GTM on the production site only, under the same consent rule as Mixpanel. */
export function GoogleTag() {
  const [load, setLoad] = useState(false);

  useEffect(() => {
    if (window.location.hostname !== PRODUCTION_HOST) return;
    let loaded = false;
    const sync = () => {
      const allowed = analyticsConsented();
      // A loaded tag cannot be unloaded: reload so a withdrawn consent takes effect now.
      if (loaded && !allowed) window.location.reload();
      loaded = allowed;
      setLoad(allowed);
    };
    sync();
    window.addEventListener(CONSENT_EVENT, sync);
    return () => window.removeEventListener(CONSENT_EVENT, sync);
  }, []);

  if (!load) return null;
  return (
    <Script id="gtm" strategy="afterInteractive">
      {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${GTM_ID}');`}
    </Script>
  );
}
