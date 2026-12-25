"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { syncAccountConsent } from "@/lib/analytics/account-consent";
import { CONSENT_EVENT, readConsent, readCountry, writeConsent, writeCountry } from "@/lib/analytics/consent";
import { browserSupabase } from "@/lib/supabase/browser";

/**
 * Cookie banner for visitors from abroad (GDPR-style opt-in). Both choices are equally
 * easy; nothing optional runs until "Accept". Visitors in Korea never see it.
 */
export function CookieConsent() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const sync = () => { void syncAccountConsent(() => browserSupabase().auth); };
    sync();
    window.addEventListener(CONSENT_EVENT, sync);
    // Signing in does not reload the page. Supabase must not be called inside its own callback.
    let account: string | null = null;
    const { data: { subscription } } = browserSupabase().auth.onAuthStateChange((event, session) => {
      const next = session?.user.id ?? null;
      if (event === "SIGNED_IN" && next !== account) setTimeout(sync, 0);
      account = next;
    });
    return () => { window.removeEventListener(CONSENT_EVENT, sync); subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    // The account's stored choice may arrive after the banner opened.
    const hide = () => { if (readConsent()) setShow(false); };
    window.addEventListener(CONSENT_EVENT, hide);
    return () => window.removeEventListener(CONSENT_EVENT, hide);
  }, []);

  useEffect(() => {
    if (readConsent()) return;
    const known = readCountry();
    if (known) { setShow(known !== "KR"); return; }
    void fetch("/api/geo", { cache: "no-store" }).then((response) => response.ok ? response.json() : { country: "KR" }).then(({ country }) => {
      writeCountry(country);
      setShow(country !== "KR");
    }).catch(() => undefined);
  }, []);

  if (!show) return null;
  const choose = (value: "granted" | "denied") => { writeConsent(value); setShow(false); };
  return (
    <div role="dialog" aria-modal="false" aria-labelledby="cookie-title" className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-xl rounded-2xl border border-[var(--border)] bg-[var(--background)] p-4 text-sm shadow-xl sm:inset-x-auto sm:right-4">
      <p id="cookie-title" className="font-semibold">Cookies · 쿠키 사용</p>
      <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
        We use essential cookies to keep you signed in. With your consent we also use analytics storage (Mixpanel, no IP, no recordings) to improve ClickToon.
        로그인 유지에 필요한 쿠키를 쓰며, 동의하면 서비스 개선을 위한 이용 통계(Mixpanel)도 사용합니다.{" "}
        <Link href="/policy/cookies" className="underline">Cookie policy · 쿠키 정책</Link>
      </p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => choose("denied")} className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold hover:border-[var(--accent)]/60">Essential only · 필수만</button>
        <button type="button" onClick={() => choose("granted")} className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold hover:border-[var(--accent)]/60">Accept all · 모두 허용</button>
      </div>
    </div>
  );
}
