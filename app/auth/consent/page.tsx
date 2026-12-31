"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AgreementFields } from "@/components/legal/agreement-fields";
import { agreementRecord, agreementsToAsk, type Agreement, type Agreements } from "@/lib/legal/agreements";
import { BUSINESS } from "@/lib/legal/business";
import { browserSupabase } from "@/lib/supabase/browser";
import { signOutHere } from "@/lib/supabase/tab-session";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { useT } from "@/lib/i18n/client";

export default function ConsentPage() {
  return <Suspense fallback={null}><Consent /></Suspense>;
}

/**
 * The proxy sends every page here until the signed-in account has accepted each required
 * agreement at its current version: first Google sign-in, older accounts, and everyone after
 * a document changes (lib/legal/agreements.ts). The only ways out are agreeing and signing out.
 */
function Consent() {
  const t = useT();
  const nextRaw = useSearchParams().get("next") ?? "/";
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") && !nextRaw.startsWith("/auth/consent") ? nextRaw : "/";
  const [agreed, setAgreed] = useState<Agreements>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [account, setAccount] = useState<{ metadata: unknown; items: Agreement[] } | null>(null);
  const ready = !!account && account.items.every((item) => !item.required || agreed[item.id]);
  const again = !!(account?.metadata as { agreements?: Agreements } | undefined)?.agreements;

  useEffect(() => {
    void browserSupabase().auth.getUser().then(({ data, error }) => {
      if (!data.user) {
        if (!error || error.name === "AuthSessionMissingError") window.location.replace("/login");
        else setError(FRIENDLY.consentLoad);
        return;
      }
      const items = agreementsToAsk(data.user.user_metadata);
      if (!items.length) window.location.replace(next);
      else setAccount({ metadata: data.user.user_metadata, items });
    }).catch(() => setError(FRIENDLY.consentLoad));
  }, [next]);

  async function submit() {
    if (!ready || !account) return;
    setBusy(true);
    setError(null);
    const { error } = await browserSupabase().auth.updateUser({ data: agreementRecord(account.metadata, account.items, agreed) });
    if (error) { setBusy(false); setError(FRIENDLY.consentSave); return; }
    // The proxy reads the session cookie; refresh it so the next page sees the new agreements.
    await browserSupabase().auth.refreshSession();
    // A full load so every cached view (session, quota) starts fresh.
    window.location.replace(next);
  }

  async function leave() {
    await signOutHere();
    window.location.replace("/");
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-5 px-6 py-12">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">{t("서비스 이용 동의")}</h1>
        <p className="text-sm text-[var(--muted)]">{again ? t("새로 추가되거나 바뀐 항목이 있어요. 계속 이용하려면 확인하고 동의해 주세요.") : t("클릭툰을 이용하려면 아래 필수 항목에 동의해 주세요.")}</p>
      </div>
      {account && <AgreementFields items={account.items} value={agreed} onChange={setAgreed} />}
      {error && <p role="alert" className="text-xs text-[var(--danger)]">{t(error)}</p>}
      <Button className="h-12 w-full" disabled={!ready || busy} onClick={() => void submit()}>{busy ? t("저장하는 중…") : t("동의하고 계속하기")}</Button>
      <Button variant="link" size="text" type="button" onClick={() => void leave()} className="underline">{t("로그아웃")}</Button>
      <p className="text-[11px] text-[var(--muted)]">{t("만 14세 미만이라면 이용할 수 없어요. 계정 삭제를 원하면 {0}로 요청해 주세요.", BUSINESS.email)}</p>
    </main>
  );
}
