"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AgreementFields } from "@/components/legal/agreement-fields";
import { AGREEMENTS, type AgreementId } from "@/lib/legal/agreements";
import { browserSupabase } from "@/lib/supabase/browser";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export default function ConsentPage() {
  return <Suspense fallback={null}><Consent /></Suspense>;
}

/**
 * Accounts without the required agreements (Google sign-in, or created before the
 * age check) land here from the proxy before using the service.
 */
function Consent() {
  const router = useRouter();
  const nextRaw = useSearchParams().get("next") ?? "/";
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") && !nextRaw.startsWith("/auth/consent") ? nextRaw : "/";
  const [agreed, setAgreed] = useState<Record<AgreementId, boolean>>({ age14: false, terms: false, privacy: false, photo: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = AGREEMENTS.every((item) => !item.required || agreed[item.id]);

  async function submit() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const { error } = await browserSupabase().auth.updateUser({ data: { agreements: { ...agreed }, agreed_at: new Date().toISOString() } });
    if (error) { setBusy(false); setError(FRIENDLY.consentSave); return; }
    // The proxy reads the session cookie; refresh it so the next page sees the new agreements.
    await browserSupabase().auth.refreshSession();
    // A full load so every cached view (session, quota) starts fresh.
    window.location.replace(next);
  }

  async function leave() {
    await browserSupabase().auth.signOut();
    router.replace("/");
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-5 px-6 py-12">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">서비스 이용 동의</h1>
        <p className="text-sm text-[var(--muted)]">클릭툰을 이용하려면 아래 필수 항목에 동의해 주세요. 약관과 개인정보 처리방침이 새로 정리되었어요.</p>
      </div>
      <AgreementFields value={agreed} onChange={setAgreed} />
      {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
      <Button className="h-12 w-full" disabled={!ready || busy} onClick={() => void submit()}>{busy ? "저장하는 중…" : "동의하고 계속하기"}</Button>
      <button type="button" onClick={() => void leave()} className="text-xs text-[var(--muted)] underline underline-offset-2">동의하지 않고 로그아웃</button>
      <p className="text-[11px] text-[var(--muted)]">만 14세 미만이라면 이용할 수 없어요. 계정 삭제를 원하면 로그인 후 마이페이지 &gt; 계정에서 탈퇴하거나 clicktoon@clicktoon.site로 요청해 주세요.</p>
    </main>
  );
}
