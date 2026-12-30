"use client";

import { useT } from "@/lib/i18n/client";
import { balanceLabel } from "@/lib/quota";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Brush, Home, Sparkles, Images, Wand2, Gift, Clapperboard } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { quotaQuery, sessionQuery, type Quota } from "@/lib/data/queries";
import { isDemoUi } from "@/lib/demo-client";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { MobileNav } from "@/components/mobile-nav";
import { ProfileMenu } from "@/components/profile-menu";
import { ButtonLink } from "@/components/ui/button";

// 요금제 · 마이페이지는 오른쪽 위 프로필 메뉴로 옮겼다 (11-26 plan C).
const TABS = [
  { href: "/", label: "홈", hint: "다른 사람 작품을 구경하고 그대로 따라 만들어요", icon: Home, exact: true },
  { href: "/workshop", label: "포즈 작업실", hint: "인형을 움직여 자세를 잡으면 그 자세대로 그려요", icon: Wand2, exact: false },
  { href: "/characters", label: "캐릭터 모음", hint: "내 캐릭터를 만들어 두고 다시 불러 써요", icon: Sparkles, exact: false },
  { href: "/my-styles", label: "내 그림체", hint: "내 그림을 올리면 내 그림체로 그려 줘요", icon: Brush, exact: false },
  { href: "/gallery", label: "내 작품", hint: "지금까지 만든 그림을 다시 보고 내려받아요", icon: Images, exact: false },
];


export function Nav() {
  const t = useT();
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


  const tabs = TABS.map(({ exact, ...tab }) => ({ ...tab, active: exact ? pathname === tab.href : pathname.startsWith(tab.href) }));

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-[var(--border)] bg-[var(--background)] px-4 md:h-16 md:gap-4 md:px-6 lg:gap-6">
      <MobileNav tabs={tabs} />
      <Link
        href="/"
        aria-label={t("클릭툰 홈")}
        className="w-28 shrink-0 pt-2 mix-blend-multiply md:w-32"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- already cut to the size it is shown at (3x) */}
        <img src="/brand/clicktoon-logo-nav.webp" alt="" width={1880} height={730} className="block h-auto w-full" />
      </Link>
      <nav aria-label={t("주 메뉴")} className="hidden shrink-0 items-center gap-1 text-sm md:flex">
        {tabs.map(({ href, label, hint, icon: Icon, active }) => (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            aria-describedby={`nav-hint-${href.slice(1) || "home"}`}
            className={[
              "group relative flex h-16 shrink-0 items-center gap-2 whitespace-nowrap px-2 transition lg:px-3",
              "after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:transition lg:after:inset-x-3",
              active
                ? "font-semibold text-[var(--accent)] after:bg-[var(--accent)]"
                : "text-[var(--muted)] after:bg-transparent hover:text-[var(--foreground)]",
            ].join(" ")}
          >
            <Icon size={15} />
            {t(label)}
            <span role="tooltip" id={`nav-hint-${href.slice(1) || "home"}`}
              className="pointer-events-none invisible absolute left-0 top-full z-20 mt-1 whitespace-nowrap rounded-md bg-[var(--foreground)] px-3 py-2 text-xs font-normal text-[var(--on-dark)] opacity-0 shadow-md transition-opacity pointer-fine:group-hover:visible pointer-fine:group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100">
              {t(hint)}
            </span>
          </Link>
        ))}
      </nav>
      <div className="ml-auto flex min-w-0 items-center gap-2 overflow-x-auto">
        {demo && (
          <span
            title={t("시연 모드 — 실제 AI 호출 없이 지정 이미지로 생성을 흉내냅니다")}
            className="flex shrink-0 items-center gap-1 rounded-md border border-[var(--warning)]/40 bg-[var(--warning)]/10 px-3 py-2 text-xs text-[var(--warning)]"
          >
            <Clapperboard size={14} />
            <span className="whitespace-nowrap font-medium">{t("시연 모드")}</span>
          </span>
        )}
        {authed && (quota || demo) && (
          <ButtonLink variant="outline" size="sm"
            href="/me?tab=credits"
            title={t("그림 1장을 만들 때마다 1회를 써요")}
            className="shrink-0 gap-1 bg-[var(--surface)] font-normal max-[374px]:hidden"
          >
            <Gift size={14} className="text-[var(--accent)]" />
            <span className="whitespace-nowrap tabular-nums text-[var(--muted)]">
              {demo ? (
                <b className="text-[var(--foreground)]">{t("시연 모드 · 차감 없음")}</b>
              ) : quota?.unlimited ? (
                <b className="text-[var(--foreground)]">{t("{0} · 무제한", t(quota.plan.name))}</b>
              ) : (
                <b className="text-[var(--foreground)]">{t(balanceLabel(quota!))}</b>
              )}
            </span>
          </ButtonLink>
        )}
      </div>
      <ProfileMenu authed={authed} email={session.data?.email ?? null} quota={quota} />
    </header>
  );
}
