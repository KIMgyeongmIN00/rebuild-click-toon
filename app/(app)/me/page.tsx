"use client";
import { Suspense, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, Coins, History, LogOut, Receipt, User, UserPen, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { browserSupabase } from "@/lib/supabase/browser";
import { sessionQuery } from "@/lib/data/queries";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { CreditsPanel } from "@/components/account/credits-panel";
import { PaymentsPanel } from "@/components/account/payments-panel";
import { PlanPanel } from "@/components/account/plan-panel";
import { DeleteAccount } from "@/components/account/delete-account";
import { UsagePanel } from "@/components/account/usage-panel";
import { ProfileSettings } from "@/components/profile/profile-settings";

const TABS = [
  { id: "credits", label: "크레딧", icon: Coins, title: "무료 생성 · 크레딧", description: "남은 무료 생성과 이용권 크레딧, 쓰이고 들어온 내역이에요." },
  { id: "payments", label: "결제 내역", icon: Receipt, title: "결제 내역", description: "결제한 주문과 영수증이에요." },
  { id: "plan", label: "플랜", icon: BadgeCheck, title: "플랜 변경 · 해지", description: "현재 플랜과 월 구독 플랜이에요." },
  { id: "usage", label: "사용 내역", icon: History, title: "사용 내역", description: "이미지 생성과 사진 분석 내역, 플랜 이용과 시간당 횟수예요." },
  { id: "profile", label: "프로필", icon: UserPen, title: "공개 프로필", description: "공개한 작품에 보이는 닉네임과 사진이에요." },
  { id: "account", label: "계정", icon: User, title: "계정", description: "로그인한 계정 정보예요." },
] as const satisfies readonly { id: string; label: string; icon: LucideIcon; title: string; description: string }[];
type TabId = (typeof TABS)[number]["id"];
const isTab = (value: string | null): value is TabId => TABS.some((tab) => tab.id === value);

// useSearchParams needs a Suspense boundary in Next 16.
export default function MyPage() {
  return (
    <Suspense fallback={null}>
      <MyPageTabs />
    </Suspense>
  );
}

/**
 * 마이페이지: side tabs in the body. The tab lives in the URL (?tab=credits)
 * so other screens, like the header credit badge, can open one directly.
 */
function MyPageTabs() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const requested = params.get("tab");
  const tab: TabId = isTab(requested) ? requested : "credits";
  const current = TABS.find((item) => item.id === tab)!;
  const select = (next: TabId) => router.replace(`${pathname}?tab=${next}`, { scroll: false });

  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-10 sm:px-8 sm:py-12">
      <div className="mb-8">
        <p className="mb-2 text-xs font-semibold tracking-[0.14em] text-[var(--accent)]">MY ACCOUNT</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">마이페이지</h1>
      </div>
      <div className="grid gap-6 md:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="마이페이지 메뉴" className="-mx-5 overflow-x-auto px-5 md:mx-0 md:overflow-visible md:px-0">
          <ul role="tablist" aria-orientation="vertical" className="flex gap-1 md:sticky md:top-20 md:flex-col">
            {TABS.map(({ id, label, icon: Icon }) => (
              <li key={id}>
                <button type="button" role="tab" id={`me-tab-${id}`} aria-selected={tab === id} aria-controls="me-panel" onClick={() => select(id)}
                  className={`flex w-full shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 py-3 text-left text-sm transition ${tab === id ? "bg-[var(--surface-2)] font-semibold text-[var(--accent)]" : "text-[var(--muted)] hover:bg-[var(--surface-2)]/60 hover:text-[var(--foreground)]"}`}>
                  <Icon size={16} aria-hidden="true" /> {label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <section id="me-panel" role="tabpanel" aria-labelledby={`me-tab-${tab}`} className="min-w-0 space-y-5">
          <div>
            <h2 className="text-lg font-semibold">{current.title}</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">{current.description}</p>
          </div>
          {tab === "credits" && <CreditsPanel onShowPlan={() => select("plan")} />}
          {tab === "payments" && <PaymentsPanel />}
          {tab === "plan" && <PlanPanel />}
          {tab === "usage" && <UsagePanel />}
          {tab === "profile" && <ProfileSettings />}
          {tab === "account" && <AccountPanel />}
        </section>
      </div>
    </main>
  );
}

function AccountPanel() {
  const router = useRouter();
  const hydrated = useHydrated();
  const email = useQuery(sessionQuery).data?.email ?? null;
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await browserSupabase().auth.signOut();
    router.push("/login");
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm">
        <User size={16} className="text-[var(--accent)]" aria-hidden="true" />
        <span className="truncate">{(hydrated && email) || "—"}</span>
      </div>
      <Button variant="outline" onClick={signOut} disabled={signingOut} className="w-full sm:w-auto">
        <LogOut size={15} /> 로그아웃
      </Button>
      <div className="border-t border-[var(--border)] pt-4"><DeleteAccount /></div>
    </div>
  );
}
