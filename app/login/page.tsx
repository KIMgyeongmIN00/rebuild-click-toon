"use client";
import { useT } from "@/lib/i18n/client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, LogIn } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { browserSupabase } from "@/lib/supabase/browser";
import { useFollowSignIn } from "@/lib/supabase/tab-session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trackLoginStarted } from "@/lib/analytics/browser";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <Login />
    </Suspense>
  );
}

function Login() {
  const t = useT();
  const reducedMotion = useReducedMotion();
  const router = useRouter();
  const sp = useSearchParams();
  const oauthError = sp.get("error");

  // open-redirect 방지: same-origin 상대 경로만 허용 (OAuth 콜백과 같은 규칙).
  const nextRaw = sp.get("next") ?? "/";
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"google" | "password" | null>(null);
  const [error, setError] = useState<string | null>(null);
  useFollowSignIn(next, busy !== null);

  async function signInWithGoogle() {
    trackLoginStarted("google");
    setBusy("google");
    setError(null);
    const { error } = await browserSupabase().auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    if (error) {
      setBusy(null); // 성공 시 구글로 리다이렉트되어 여기로 안 돌아옴
      setError(FRIENDLY.loginGoogle);
    }
  }

  async function signInWithPassword(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    trackLoginStarted("password");
    setBusy("password");
    setError(null);
    const { error } = await browserSupabase().auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      setBusy(null);
      // 계정 존재 여부가 드러나지 않도록 사유를 구분하지 않는다.
      setError(FRIENDLY.loginPassword);
      return;
    }
    // 세션 쿠키가 서버에도 반영되도록 새로고침 후 이동.
    router.replace(next);
    router.refresh();
  }

  return (
    <main className="flex min-h-dvh flex-col bg-[var(--background)] md:grid md:grid-cols-2">
      <motion.section
        aria-label={t("로그인")}
        initial={reducedMotion ? false : { opacity: 0, x: -18 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: reducedMotion ? 0 : 1, duration: 0.55, ease: "easeOut" }}
        className="order-2 flex flex-1 items-center justify-center px-6 pb-14 pt-8 sm:px-12 md:order-1 md:py-16"
      >
      <div className="w-full max-w-[390px]">
        <Link href="/workshop" className="mb-10 inline-flex items-center gap-2 text-sm text-[var(--muted)] transition-colors hover:text-[var(--accent)]"><ArrowLeft size={16} /> {t("작업실로 돌아가기")}</Link>
        <div className="mb-8">
          <p className="mb-3 text-xs font-semibold text-[var(--accent)]">WELCOME TO CLICKTOON</p>
          <h1 className="text-3xl font-semibold tracking-tight">{t("다시 만나 반가워요")}</h1>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            {t("로그인하고 나만의 장면을 이어서 만들어 보세요.")}
          </p>
        </div>

        <Button
          onClick={signInWithGoogle}
          disabled={!!busy}
          className="h-12 w-full"
        >
          {busy === "google" ? t("이동 중…") : t("Google로 계속하기")}
        </Button>

        <div className="my-5 flex items-center gap-3">
          <span className="h-px flex-1 bg-[var(--border)]" />
          <span className="text-[11px] text-[var(--muted)]">{t("또는")}</span>
          <span className="h-px flex-1 bg-[var(--border)]" />
        </div>

        <form onSubmit={signInWithPassword} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="email" className="text-xs">
              {t("이메일")}
            </Label>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="h-12"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="password" className="text-xs">
              {t("비밀번호")}
            </Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="h-12"
            />
          </div>
          <Button
            type="submit"
            variant="outline"
            disabled={!!busy || !email || !password}
            className="h-12 w-full"
          >
            <LogIn size={15} />
            {busy === "password" ? t("로그인 중…") : t("이메일로 로그인")}
          </Button>
        </form>

        <p className="mt-5 text-xs text-[var(--muted)]">
          {t("처음이세요?")} <Link href={`/signup?next=${encodeURIComponent(next)}`} className="font-medium text-[var(--accent)] underline-offset-2 hover:underline">{t("이메일로 가입하기")}</Link>
        </p>

        {(error || oauthError) && (
          <p role="alert" className="mt-4 rounded-md border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3 py-2 text-xs text-[var(--danger)]">
            {t(error) || t(FRIENDLY.loginFailed)}
          </p>
        )}
      </div>
      </motion.section>
      <section className="relative order-1 flex min-h-[230px] items-center justify-center px-8 py-12 md:order-2 md:min-h-dvh md:px-12">
        <motion.div
          aria-hidden="true"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: reducedMotion ? 0 : 0.65, duration: 0.9, ease: "easeOut" }}
          className="absolute inset-0 bg-[var(--surface-2)]"
        />
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, x: "-25vw", y: 12 }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          transition={{ opacity: { duration: 0.55 }, y: { duration: 0.55 }, x: { delay: 0.65, duration: 0.9, ease: [0.22, 1, 0.36, 1] } }}
          className="relative w-full max-w-[580px] text-center mix-blend-multiply"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- already cut to the size it is shown at (2x) */}
          <img src="/brand/clicktoon-logo-wide.webp" alt={t("ClickToon 클릭툰")} width={1880} height={730} className="h-auto w-full" />
          <p className="mt-3 text-sm leading-relaxed text-[var(--accent)] md:mt-6">{t("상상하던 장면, 클릭으로 시작해요.")}</p>
        </motion.div>
      </section>
    </main>
  );
}
