"use client";
import { useT } from "@/lib/i18n/client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, MailCheck, UserPlus } from "lucide-react";
import { browserSupabase } from "@/lib/supabase/browser";
import { useFollowSignIn } from "@/lib/supabase/tab-session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { agreementRecord, AGREEMENTS, type Agreements } from "@/lib/legal/agreements";
import { AgreementFields } from "@/components/legal/agreement-fields";
import { QueryProvider } from "@/components/query-provider";
import { policyQuery } from "@/lib/data/queries";
import { DEFAULT_POLICY } from "@/lib/service-policy";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export default function SignupPage() {
  return (
    <QueryProvider>
      <Suspense fallback={null}>
        <Signup />
      </Suspense>
    </QueryProvider>
  );
}

const MIN_PASSWORD = 8;

/**
 * TEMPORARY email sign-up (2026-11-23) until the planned sign-up flow
 * (J1-J5) arrives: Supabase email + password with the required agreements.
 * When the project asks for email confirmation the user is told to check
 * their mail; the link lands on /auth/callback and then `next`.
 */
function Signup() {
  const t = useT();
  const policy = useQuery(policyQuery).data ?? DEFAULT_POLICY;
  const router = useRouter();
  const sp = useSearchParams();
  // Same open-redirect rule as login and the OAuth callback.
  const nextRaw = sp.get("next") ?? "/";
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [agreed, setAgreed] = useState<Agreements>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  useFollowSignIn(next, busy);

  const allAgreed = AGREEMENTS.every((item) => !item.required || agreed[item.id]);
  const passwordProblem = password && password.length < MIN_PASSWORD ? t("비밀번호는 {0}자 이상으로 정해 주세요.", MIN_PASSWORD)
    : confirm && confirm !== password ? t("비밀번호가 서로 달라요.") : null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !allAgreed || passwordProblem || !email || !password) return;
    setBusy(true);
    setError(null);
    const { data, error } = await browserSupabase().auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
        data: { ...agreementRecord(null, AGREEMENTS, agreed), signup_flow: "email-temporary" },
      },
    });
    setBusy(false);
    if (error) {
      setError(/registered|exists/i.test(error.message) ? t("이미 가입된 이메일이에요. 로그인해 주세요.")
        : /password/i.test(error.message) ? t("비밀번호가 너무 쉬워요. 다른 비밀번호를 써 주세요.")
        : t("가입하지 못했어요. 잠시 후 다시 시도해 주세요."));
      return;
    }
    // Supabase answers with an empty identity list for an address that already exists.
    if (data.user && data.user.identities && data.user.identities.length === 0) {
      setError(FRIENDLY.signupTaken);
      return;
    }
    if (data.session) {
      router.replace(next);
      router.refresh();
      return;
    }
    setSentTo(email.trim());
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--background)] px-6 py-12">
      <div className="w-full max-w-[420px]">
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="mb-8 inline-flex items-center gap-2 text-sm text-[var(--muted)] transition-colors hover:text-[var(--accent)]"><ArrowLeft size={16} /> {t("로그인으로 돌아가기")}</Link>
        {sentTo ? (
          <div className="space-y-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
            <MailCheck size={36} className="text-[var(--accent)]" aria-hidden="true" />
            <h1 className="text-xl font-semibold">{t("메일함을 확인해 주세요")}</h1>
            <p className="text-sm leading-relaxed text-[var(--muted)]"><b className="text-[var(--foreground)]">{t(sentTo)}</b>{t("로 인증 메일을 보냈어요. 메일의 링크를 누르면 가입이 끝나고 바로 이어서 쓸 수 있어요.")}</p>
            <p className="text-xs text-[var(--muted)]">{t("메일이 안 보이면 스팸함도 확인해 주세요.")}</p>
          </div>
        ) : (
          <>
            <div className="mb-6">
              <p className="mb-2 text-xs font-semibold text-[var(--accent)]">JOIN CLICKTOON</p>
              <h1 className="text-2xl font-semibold tracking-tight">{t("이메일로 가입하기")}</h1>
              <p className="mt-2 text-sm text-[var(--muted)]">{t("가입하면 무료 플랜으로 AI 생성 {0}회를 쓸 수 있고, 쓴 만큼 {1}시간 뒤 다시 채워져요.", policy.freeGenerations, policy.freeReturnHours)}</p>
            </div>
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-1">
                <Label htmlFor="email" className="text-xs">{t("이메일")}</Label>
                <Input id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" className="h-12" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="password" className="text-xs">{t("비밀번호 ({0}자 이상)", MIN_PASSWORD)}</Label>
                <Input id="password" type="password" autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="h-12" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="confirm" className="text-xs">{t("비밀번호 확인")}</Label>
                <Input id="confirm" type="password" autoComplete="new-password" required value={confirm} onChange={(event) => setConfirm(event.target.value)} className="h-12" />
              </div>
              {passwordProblem && <p className="text-xs text-[var(--danger)]">{t(passwordProblem)}</p>}
              <AgreementFields value={agreed} onChange={setAgreed} />
              <Button type="submit" disabled={busy || !allAgreed || !!passwordProblem || !email || !password || !confirm} className="h-12 w-full">
                <UserPlus size={15} /> {busy ? t("가입하는 중…") : t("가입하기")}
              </Button>
            </form>
            {error && <p role="alert" className="mt-4 rounded-md border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3 py-2 text-xs text-[var(--danger)]">{t(error)}</p>}
            <p className="mt-6 text-xs text-[var(--muted)]">{t("이미 계정이 있나요?")} <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-[var(--accent)] underline-offset-2 hover:underline">{t("로그인")}</Link></p>
          </>
        )}
      </div>
    </main>
  );
}
