"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, MailCheck, UserPlus } from "lucide-react";
import { browserSupabase } from "@/lib/supabase/browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function SignupPage() {
  return (
    <Suspense fallback={null}>
      <Signup />
    </Suspense>
  );
}

const MIN_PASSWORD = 8;
/** Required agreements. Photo processing consent moved here from the photo popup (W3). */
const AGREEMENTS = [
  { id: "terms", label: "이용약관에 동의해요", href: "/policy/terms" },
  { id: "privacy", label: "개인정보 수집 · 이용에 동의해요", href: "/policy/terms#privacy" },
  { id: "photo", label: "사진에서 자세 가져오기의 사진 처리 방식에 동의해요", href: "/policy/photo" },
] as const;
type AgreementId = (typeof AGREEMENTS)[number]["id"];

/**
 * TEMPORARY email sign-up (2026-11-23) until the planned sign-up flow
 * (J1-J5) arrives: Supabase email + password with the required agreements.
 * When the project asks for email confirmation the user is told to check
 * their mail; the link lands on /auth/callback and then `next`.
 */
function Signup() {
  const router = useRouter();
  const sp = useSearchParams();
  // Same open-redirect rule as login and the OAuth callback.
  const nextRaw = sp.get("next") ?? "/";
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [agreed, setAgreed] = useState<Record<AgreementId, boolean>>({ terms: false, privacy: false, photo: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const allAgreed = AGREEMENTS.every((item) => agreed[item.id]);
  const passwordProblem = password && password.length < MIN_PASSWORD ? `비밀번호는 ${MIN_PASSWORD}자 이상으로 정해 주세요.`
    : confirm && confirm !== password ? "비밀번호가 서로 달라요." : null;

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
        data: { agreements: { terms: true, privacy: true, photo: true }, agreed_at: new Date().toISOString(), signup_flow: "email-temporary" },
      },
    });
    setBusy(false);
    if (error) {
      setError(/registered|exists/i.test(error.message) ? "이미 가입된 이메일이에요. 로그인해 주세요."
        : /password/i.test(error.message) ? "비밀번호가 너무 쉬워요. 다른 비밀번호를 써 주세요."
        : "가입하지 못했어요. 잠시 후 다시 시도해 주세요.");
      return;
    }
    // Supabase answers with an empty identity list for an address that already exists.
    if (data.user && data.user.identities && data.user.identities.length === 0) {
      setError("이미 가입된 이메일이에요. 로그인해 주세요.");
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
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="mb-8 inline-flex items-center gap-2 text-sm text-[var(--muted)] transition-colors hover:text-[var(--accent)]"><ArrowLeft size={16} /> 로그인으로 돌아가기</Link>
        {sentTo ? (
          <div className="space-y-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
            <MailCheck size={36} className="mx-auto text-[var(--accent)]" aria-hidden="true" />
            <h1 className="text-xl font-semibold">메일함을 확인해 주세요</h1>
            <p className="text-sm leading-relaxed text-[var(--muted)]"><b className="text-[var(--foreground)]">{sentTo}</b>로 인증 메일을 보냈어요. 메일의 링크를 누르면 가입이 끝나고 바로 이어서 쓸 수 있어요.</p>
            <p className="text-xs text-[var(--muted)]">메일이 안 보이면 스팸함도 확인해 주세요.</p>
          </div>
        ) : (
          <>
            <div className="mb-6">
              <p className="mb-2 text-xs font-semibold tracking-[0.16em] text-[var(--accent)]">JOIN CLICKTOON</p>
              <h1 className="text-2xl font-semibold tracking-tight">이메일로 가입하기</h1>
              <p className="mt-2 text-sm text-[var(--muted)]">가입하면 무료 플랜으로 AI 생성 10회를 쓸 수 있고, 쓴 만큼 24시간 뒤 다시 채워져요.</p>
            </div>
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-xs">이메일</Label>
                <Input id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" className="h-12" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password" className="text-xs">비밀번호 ({MIN_PASSWORD}자 이상)</Label>
                <Input id="password" type="password" autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="h-12" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm" className="text-xs">비밀번호 확인</Label>
                <Input id="confirm" type="password" autoComplete="new-password" required value={confirm} onChange={(event) => setConfirm(event.target.value)} className="h-12" />
              </div>
              {passwordProblem && <p className="text-xs text-[var(--danger)]">{passwordProblem}</p>}
              <fieldset className="space-y-2 rounded-2xl border border-[var(--border)] p-4">
                <legend className="px-1 text-xs font-medium">약관 동의</legend>
                <label className="flex items-center gap-2 border-b border-[var(--border)] pb-2 text-sm font-medium">
                  <input type="checkbox" checked={allAgreed} onChange={(event) => setAgreed({ terms: event.target.checked, privacy: event.target.checked, photo: event.target.checked })} />
                  모두 동의해요
                </label>
                {AGREEMENTS.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={agreed[item.id]} onChange={(event) => setAgreed((current) => ({ ...current, [item.id]: event.target.checked }))} />
                      <span><span className="text-[var(--accent)]">(필수)</span> {item.label}</span>
                    </label>
                    <Link href={item.href} target="_blank" className="shrink-0 text-[var(--muted)] underline underline-offset-2">보기</Link>
                  </div>
                ))}
              </fieldset>
              <Button type="submit" disabled={busy || !allAgreed || !!passwordProblem || !email || !password || !confirm} className="h-12 w-full">
                <UserPlus size={15} /> {busy ? "가입하는 중…" : "가입하기"}
              </Button>
            </form>
            {error && <p role="alert" className="mt-4 rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3 py-2 text-center text-xs text-[var(--danger)]">{error}</p>}
            <p className="mt-6 text-center text-xs text-[var(--muted)]">이미 계정이 있나요? <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-[var(--accent)] underline-offset-2 hover:underline">로그인</Link></p>
          </>
        )}
      </div>
    </main>
  );
}
