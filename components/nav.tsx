"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Sparkles, User, Images, Wand2, LogIn, Gift, Clapperboard, CreditCard, Tag } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { quotaQuery, sessionQuery, type Quota } from "@/lib/data/queries";
import { isDemoUi } from "@/lib/demo-client";
import { useHydrated } from "@/lib/ui/use-hydrated";

const TABS = [
  { href: "/", label: "홈", icon: Home, exact: true },
  { href: "/workshop", label: "포즈 작업실", icon: Wand2, exact: false },
  { href: "/pricing", label: "요금제", icon: Tag, exact: false },
  { href: "/characters", label: "캐릭터 모음", icon: Sparkles, exact: false },
  { href: "/gallery", label: "내 작품", icon: Images, exact: false },
  { href: "/me", label: "마이페이지", icon: User, exact: false },
];


export function Nav() {
  const pathname = usePathname();
  // Shared cache: moving between pages no longer re-asks for the session and credits.
  const hydrated = useHydrated();
  const session = useQuery(sessionQuery);
  const authed = !hydrated || session.isPending ? null : !!session.data;
  const cachedQuota: Quota | null = useQuery({ ...quotaQuery, enabled: !!session.data }).data ?? null;
  const quota = hydrated ? cachedQuota : null;
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    setDemo(isDemoUi());
  }, [pathname]);


  return (
    <header className="sticky top-0 z-30 flex shrink-0 flex-wrap items-center gap-x-3 border-b border-[var(--border)] bg-[var(--background)] px-4 py-2 sm:h-16 sm:flex-nowrap sm:gap-6 sm:overflow-x-auto sm:px-6 sm:py-0">
      <Link
        href="/"
        aria-label="클릭툰 홈"
        className="w-32 shrink-0 pt-2 mix-blend-multiply"
      >
        <svg aria-hidden="true" viewBox="150 790 1880 730" className="block w-full">
          <image href="/brand/clicktoon-logo-original.png" width="2250" height="2135" />
        </svg>
      </Link>
      <nav aria-label="주 메뉴" className="order-3 flex w-full items-center gap-1 overflow-x-auto text-sm sm:order-none sm:w-auto sm:shrink-0 sm:overflow-visible">
        {TABS.map((t) => {
          const active = t.exact
            ? pathname === t.href
            : pathname.startsWith(t.href);
          const Icon = t.icon;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={[
                "flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2.5 transition",
                active
                  ? "bg-[var(--surface-2)] font-semibold text-[var(--accent)]"
                  : "text-[var(--muted)] hover:bg-[var(--surface-2)]/60 hover:text-[var(--foreground)]",
              ].join(" ")}
            >
              <Icon size={15} />
              {t.label}
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex max-w-[calc(100%-9rem)] shrink items-center gap-2 overflow-x-auto sm:max-w-none sm:shrink-0 sm:overflow-visible">
        {demo && (
          <span
            title="시연 모드 — 실제 AI 호출 없이 지정 이미지로 생성을 흉내냅니다"
            className="flex shrink-0 items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-600 dark:text-amber-400"
          >
            <Clapperboard size={14} />
            <span className="whitespace-nowrap font-medium">시연 모드</span>
          </span>
        )}
        {authed === false && (
          <Link
            href="/login"
            className="flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs transition hover:border-[var(--accent)]/60"
          >
            <LogIn size={14} className="text-[var(--accent)]" />
            <span className="whitespace-nowrap">로그인</span>
          </Link>
        )}
        {authed && (quota || demo) && (
          <Link
            href="/me?tab=credits"
            title="크레딧 관리 열기"
            className="flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs transition hover:border-[var(--accent)]/60"
          >
            <Gift size={14} className="text-[var(--accent)]" />
            <span className="whitespace-nowrap tabular-nums text-[var(--muted)]">
              {demo || quota?.unlimited ? (
                <b className="text-[var(--foreground)]">베타 크레딧 무제한 · 신규 생성 시간당 3회</b>
              ) : (
                <>
                  포즈{" "}
                  <b className="text-[var(--foreground)]">{quota!.pose.left}</b> ·
                  컨셉{" "}
                  <b className="text-[var(--foreground)]">
                    {quota!.concept.left}
                  </b>
                  {" · 공통 "}<b className="text-[var(--foreground)]">{quota!.paidLeft ?? 0}</b>
                </>
              )}
            </span>
          </Link>
        )}
        {authed && (
          <Link
            href="/charge"
            title="크레딧 충전"
            className={[
              "flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition",
              pathname.startsWith("/charge")
                ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--foreground)]"
                : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]/60",
            ].join(" ")}
          >
            <CreditCard size={14} className="text-[var(--accent)]" />
            <span className="whitespace-nowrap">충전</span>
          </Link>
        )}
        <Link href="/workshop" className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-fg)] transition hover:opacity-90">
          바로 만들어 보기
        </Link>
      </div>
    </header>
  );
}
