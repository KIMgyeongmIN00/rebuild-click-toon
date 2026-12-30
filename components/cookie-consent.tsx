"use client";

import { useT } from "@/lib/i18n/client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { syncAccountConsent } from "@/lib/analytics/account-consent";
import { CONSENT_EVENT, readConsent, readCountry, writeConsent, writeCountry } from "@/lib/analytics/consent";
import { browserSupabase } from "@/lib/supabase/browser";
import { Button } from "@/components/ui/button";

/**
 * Cookie banner for every visitor who has not chosen yet. Both choices are equally easy.
 * Abroad nothing optional runs until "Accept" (GDPR-style opt-in). In Korea collection is on
 * by default, so the banner says so and "essential only" stops it (lib/analytics/consent.ts).
 */
export function CookieConsent() {
  const t = useT();
  const [show, setShow] = useState<"korea" | "abroad" | null>(null);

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
    const hide = () => { if (readConsent()) setShow(null); };
    window.addEventListener(CONSENT_EVENT, hide);
    return () => window.removeEventListener(CONSENT_EVENT, hide);
  }, []);

  useEffect(() => {
    if (readConsent()) return;
    const open = (country: string) => { if (!readConsent()) setShow(country === "KR" ? "korea" : "abroad"); };
    const known = readCountry();
    if (known) { open(known); return; }
    void fetch("/api/geo", { cache: "no-store" }).then((response) => response.ok ? response.json() : { country: "KR" }).then(({ country }) => {
      writeCountry(country);
      open(country);
    }).catch(() => undefined);
  }, []);

  if (!show) return null;
  const choose = (value: "granted" | "denied") => { writeConsent(value); setShow(null); };
  return (
    <div role="dialog" aria-modal="false" aria-labelledby="cookie-title" className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-md rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 text-sm shadow-xl sm:left-4 sm:right-auto">
      <p id="cookie-title" className="font-semibold">{show === "korea" ? t("쿠키 사용 안내") : t("Cookies · 쿠키 사용")}</p>
      <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
        {show === "korea" ? (
          <>{t("로그인 유지에 필요한 쿠키와 함께, 이용 통계와 오류 수집을 사용하고 있어요. ‘필수만’을 누르면 바로 중단해요.")}
            <Link href="/policy/cookies" className="underline">{t("쿠키 정책")}</Link></>
        ) : (
          <>{t("We use essential cookies to keep you signed in. With your consent we also use analytics cookies and browser error reports to improve ClickToon. 로그인 유지에 필요한 쿠키를 쓰며, 동의하면 서비스 개선을 위한 이용 통계와 브라우저 오류 수집도 사용합니다.")}
        <Link href="/policy/cookies" className="underline">{t("Cookie policy · 쿠키 정책")}</Link></>
        )}
      </p>
      <div className="mt-3 flex gap-2">
        <Button variant="outline" size="sm" type="button" onClick={() => choose("denied")} className="flex-1 bg-[var(--surface)]">{show === "korea" ? t("필수만") : t("Essential only · 필수만")}</Button>
        <Button variant="outline" size="sm" type="button" onClick={() => choose("granted")} className="flex-1 bg-[var(--surface)]">{show === "korea" ? t("모두 허용") : t("Accept all · 모두 허용")}</Button>
      </div>
    </div>
  );
}
