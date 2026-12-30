"use client";

import { useT } from "@/lib/i18n/client";
import type { Translate } from "@/lib/i18n/translate";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Images, LogIn, LogOut, MessageSquare, Tag, User, UserRound } from "lucide-react";
import { signOutHere } from "@/lib/supabase/tab-session";
import { policyQuery, type Quota } from "@/lib/data/queries";
import { OPEN_SURVEY_EVENT } from "@/lib/ui/service-survey";
import { DEFAULT_POLICY } from "@/lib/service-policy";
import { BRAND_URL } from "@/lib/seo/site";
import { LanguageChoice } from "@/components/language-choice";
import { Button, ButtonLink } from "@/components/ui/button";

type ProfileMenuProps = {
  /** null while the session is still being checked. */
  authed: boolean | null;
  email: string | null;
  quota: Quota | null;
};

function planSummary(t: Translate, quota: Quota): { title: string; detail: string } {
  if (quota.unlimited) return { title: t("{0} · 무제한", t(quota.plan.name)), detail: t("생성해도 차감되지 않아요") };
  const refill = quota.freeRefillAt ? t(" · 다음 1회 회복 {0}", new Date(quota.freeRefillAt).toLocaleString(t.tag, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })) : "";
  if (quota.plan.kind === "free") return { title: t("무료 플랜"), detail: t("무료 생성 {0}/{1}회{2}", quota.free, quota.plan.dailyFreeCredits, t(refill)) };
  const end = quota.plan.periodEnd ? t(" · {0}까지", new Date(quota.plan.periodEnd).toLocaleDateString(t.tag)) : "";
  return { title: t("{0} 플랜", t(quota.plan.name)), detail: t("보유 {0} 크레딧{1}", quota.paid.toLocaleString(t.tag), t(end)) };
}

const ITEM = "flex items-center gap-3 px-4 py-3 text-sm transition hover:bg-[var(--surface-2)]";
const POLICY = "py-2 underline-offset-2 hover:text-[var(--foreground)] hover:underline";

/**
 * Round profile button at the right of the header (11-26 plan C). Opens a menu
 * with the plan card, 마이페이지, 내 작품 and 로그아웃 — or 로그인 · 회원가입 ·
 * 요금제 for visitors — and, for everyone, the policies and business details the
 * app has no footer for. On small screens the menu rises from the bottom.
 */
export function ProfileMenu({ authed, email, quota }: ProfileMenuProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const policy = useQuery({ ...policyQuery, enabled: open && authed === false }).data ?? DEFAULT_POLICY;
  const [signingOut, setSigningOut] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);

  async function signOut() {
    setSigningOut(true);
    await signOutHere();
    setOpen(false);
    router.push("/login");
    setSigningOut(false);
  }

  const name = email ? email.split("@")[0] : "";
  const initial = name ? name[0]!.toUpperCase() : "";
  const plan = quota ? planSummary(t, quota) : null;

  return (
    <div ref={root} className="relative shrink-0">
      <Button variant="plain" type="button" onClick={() => setOpen((value) => !value)} aria-haspopup="menu" aria-expanded={open} aria-controls={menuId}
        aria-label={authed ? t("프로필 메뉴") : t("로그인 메뉴")}
        className={`flex h-9 w-9 items-center justify-center rounded-full border text-sm font-semibold transition ${authed ? "border-[var(--accent)]/40 bg-[var(--accent)]/15 text-[var(--accent)]" : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"} ${open ? "ring-2 ring-[var(--accent)]/40" : "hover:border-[var(--accent)]/60"}`}>
        {authed && initial ? initial : <UserRound size={17} aria-hidden="true" />}
      </Button>
      {open && (
        <>
          <div aria-hidden="true" className="fixed inset-0 z-40 bg-[var(--stage)]/30 sm:hidden" />
          <div id={menuId} role="menu" aria-label={authed ? t("프로필 메뉴") : t("로그인 메뉴")}
            className="fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-xl border border-[var(--border)] bg-[var(--background)] pb-[env(safe-area-inset-bottom)] shadow-xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:w-72 sm:rounded-xl">
            {authed ? <>
              <div className="flex items-center gap-3 px-4 pb-3 pt-4">
                <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent)]/15 font-semibold text-[var(--accent)]">{initial}</span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{name}</p>
                  <p className="truncate text-xs text-[var(--muted)]">{email}</p>
                </div>
              </div>
              {plan && (
                <div className="mx-3 mb-2 rounded-lg bg-[var(--surface-2)] px-3 py-3">
                  <p className="text-[11px] text-[var(--muted)]">{t("현재 플랜")}</p>
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold">{t(plan.title)}</p>
                    <Link role="menuitem" href="/pricing" className="flex shrink-0 items-center text-xs font-medium text-[var(--accent)] hover:underline">{t("플랜 보기")}<ChevronRight size={13} aria-hidden="true" /></Link>
                  </div>
                  <p className=" text-[11px] text-[var(--muted)]">{t(plan.detail)}</p>
                </div>
              )}
              <div className="border-t border-[var(--border)] py-1">
                <Link role="menuitem" href="/me" className={ITEM}><User size={16} className="text-[var(--muted)]" aria-hidden="true" /><span><span className="block">{t("마이페이지")}</span><span className="block text-[11px] text-[var(--muted)]">{t("크레딧 · 이용 내역 · 플랜 · 계정")}</span></span></Link>
                <Link role="menuitem" href="/gallery" className={ITEM}><Images size={16} className="text-[var(--muted)]" aria-hidden="true" />{t("내 작품")}</Link>
                <Button variant="plain" role="menuitem" type="button" onClick={() => { setOpen(false); window.dispatchEvent(new Event(OPEN_SURVEY_EVENT)); }} className={`${ITEM} w-full`}><MessageSquare size={16} className="text-[var(--muted)]" aria-hidden="true" />{t("의견 보내기")}</Button>
              </div>
              <div className="border-t border-[var(--border)] py-1">
                <Button variant="plain" role="menuitem" type="button" onClick={() => void signOut()} disabled={signingOut} className={`${ITEM} w-full text-[var(--danger)] disabled:opacity-60`}><LogOut size={16} aria-hidden="true" />{t("로그아웃")}</Button>
              </div>
            </> : <>
              <div className="space-y-3 p-4">
                <div>
                  <p className="text-sm font-semibold">{t("로그인하고 장면을 저장하세요")}</p>
                  <p className=" text-xs text-[var(--muted)]">{t("사진에서 자세 가져오기 · 자세 저장 · 무료 {0}회 생성({1}시간 뒤 1개씩 회복)", policy.freeGenerations, policy.freeReturnHours)}</p>
                </div>
                <ButtonLink size="lg" role="menuitem" href={`/login?next=${encodeURIComponent(pathname)}`} className="w-full"><LogIn size={15} aria-hidden="true" />{t("로그인")}</ButtonLink>
                <ButtonLink variant="outline" size="lg" role="menuitem" href={`/signup?next=${encodeURIComponent(pathname)}`} className="w-full bg-[var(--surface)]">{t("회원가입")}</ButtonLink>
              </div>
              <div className="border-t border-[var(--border)] py-1">
                <Link role="menuitem" href="/pricing" className={ITEM}><Tag size={16} className="text-[var(--muted)]" aria-hidden="true" />{t("요금제 보기")}</Link>
              </div>
            </>}
            <LanguageChoice />
            <div className="flex flex-wrap gap-x-4 border-t border-[var(--border)] px-4 py-2 text-xs text-[var(--muted)]">
              <Link role="menuitem" href="/policy/terms" className={POLICY}>{t("이용약관")}</Link>
              <Link role="menuitem" href="/policy/privacy" className={`${POLICY} font-semibold text-[var(--foreground)]`}>{t("개인정보 처리방침")}</Link>
              <a role="menuitem" href={`${BRAND_URL}/#business`} className={POLICY}>{t("사업자 정보")}</a>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
