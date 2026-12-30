"use client";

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
import { Button, ButtonLink } from "@/components/ui/button";

type ProfileMenuProps = {
  /** null while the session is still being checked. */
  authed: boolean | null;
  email: string | null;
  quota: Quota | null;
};

function planSummary(quota: Quota): { title: string; detail: string } {
  if (quota.unlimited) return { title: `${quota.plan.name} · 무제한`, detail: "생성해도 차감되지 않아요" };
  const refill = quota.freeRefillAt ? ` · 다음 1회 회복 ${new Date(quota.freeRefillAt).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}` : "";
  if (quota.plan.kind === "free") return { title: "무료 플랜", detail: `무료 생성 ${quota.free}/${quota.plan.dailyFreeCredits}회${refill}` };
  const end = quota.plan.periodEnd ? ` · ${new Date(quota.plan.periodEnd).toLocaleDateString("ko-KR")}까지` : "";
  return { title: `${quota.plan.name} 플랜`, detail: `보유 ${quota.paid.toLocaleString("ko-KR")} 크레딧${end}` };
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
  const plan = quota ? planSummary(quota) : null;

  return (
    <div ref={root} className="relative shrink-0">
      <Button variant="plain" type="button" onClick={() => setOpen((value) => !value)} aria-haspopup="menu" aria-expanded={open} aria-controls={menuId}
        aria-label={authed ? "프로필 메뉴" : "로그인 메뉴"}
        className={`flex h-9 w-9 items-center justify-center rounded-full border text-sm font-semibold transition ${authed ? "border-[var(--accent)]/40 bg-[var(--accent)]/15 text-[var(--accent)]" : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"} ${open ? "ring-2 ring-[var(--accent)]/40" : "hover:border-[var(--accent)]/60"}`}>
        {authed && initial ? initial : <UserRound size={17} aria-hidden="true" />}
      </Button>
      {open && (
        <>
          <div aria-hidden="true" className="fixed inset-0 z-40 bg-[var(--stage)]/30 sm:hidden" />
          <div id={menuId} role="menu" aria-label={authed ? "프로필 메뉴" : "로그인 메뉴"}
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
                  <p className="text-[11px] text-[var(--muted)]">현재 플랜</p>
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold">{plan.title}</p>
                    <Link role="menuitem" href="/pricing" className="flex shrink-0 items-center text-xs font-medium text-[var(--accent)] hover:underline">플랜 보기<ChevronRight size={13} aria-hidden="true" /></Link>
                  </div>
                  <p className=" text-[11px] text-[var(--muted)]">{plan.detail}</p>
                </div>
              )}
              <div className="border-t border-[var(--border)] py-1">
                <Link role="menuitem" href="/me" className={ITEM}><User size={16} className="text-[var(--muted)]" aria-hidden="true" /><span><span className="block">마이페이지</span><span className="block text-[11px] text-[var(--muted)]">크레딧 · 이용 내역 · 플랜 · 계정</span></span></Link>
                <Link role="menuitem" href="/gallery" className={ITEM}><Images size={16} className="text-[var(--muted)]" aria-hidden="true" />내 작품</Link>
                <Button variant="plain" role="menuitem" type="button" onClick={() => { setOpen(false); window.dispatchEvent(new Event(OPEN_SURVEY_EVENT)); }} className={`${ITEM} w-full`}><MessageSquare size={16} className="text-[var(--muted)]" aria-hidden="true" />의견 보내기</Button>
              </div>
              <div className="border-t border-[var(--border)] py-1">
                <Button variant="plain" role="menuitem" type="button" onClick={() => void signOut()} disabled={signingOut} className={`${ITEM} w-full text-[var(--danger)] disabled:opacity-60`}><LogOut size={16} aria-hidden="true" />로그아웃</Button>
              </div>
            </> : <>
              <div className="space-y-3 p-4">
                <div>
                  <p className="text-sm font-semibold">로그인하고 장면을 저장하세요</p>
                  <p className=" text-xs text-[var(--muted)]">사진에서 자세 가져오기 · 자세 저장 · 무료 {policy.freeGenerations}회 생성({policy.freeReturnHours}시간 뒤 1개씩 회복)</p>
                </div>
                <ButtonLink size="lg" role="menuitem" href={`/login?next=${encodeURIComponent(pathname)}`} className="w-full"><LogIn size={15} aria-hidden="true" />로그인</ButtonLink>
                <ButtonLink variant="outline" size="lg" role="menuitem" href={`/signup?next=${encodeURIComponent(pathname)}`} className="w-full bg-[var(--surface)]">회원가입</ButtonLink>
              </div>
              <div className="border-t border-[var(--border)] py-1">
                <Link role="menuitem" href="/pricing" className={ITEM}><Tag size={16} className="text-[var(--muted)]" aria-hidden="true" />요금제 보기</Link>
              </div>
            </>}
            <div className="flex flex-wrap gap-x-4 border-t border-[var(--border)] px-4 py-2 text-xs text-[var(--muted)]">
              <Link role="menuitem" href="/policy/terms" className={POLICY}>이용약관</Link>
              <Link role="menuitem" href="/policy/privacy" className={`${POLICY} font-semibold text-[var(--foreground)]`}>개인정보 처리방침</Link>
              <a role="menuitem" href={`${BRAND_URL}/#business`} className={POLICY}>사업자 정보</a>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
