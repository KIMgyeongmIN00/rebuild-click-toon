"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { quotaQuery, sessionQuery } from "@/lib/data/queries";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { useRouter } from "next/navigation";
import { Gift, LogOut, User, CreditCard, Coins } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { browserSupabase } from "@/lib/supabase/browser";
import { useWallet } from "@/lib/credits/use-wallet";

type Quota = { unlimited?: boolean };

// 내 계정 — 무료 쿼터 현황과 크레딧 잔액, 결제 진입점.
export default function MyPage() {
  const router = useRouter();
  const hydrated = useHydrated();
  const cachedEmail = useQuery(sessionQuery).data?.email ?? null;
  const cachedQuota: Quota | null = useQuery(quotaQuery).data ?? null;
  const email = hydrated ? cachedEmail : null;
  const quota = hydrated ? cachedQuota : null;
  const [signingOut, setSigningOut] = useState(false);
  const { balance: credits } = useWallet();


  async function signOut() {
    setSigningOut(true);
    await browserSupabase().auth.signOut();
    router.push("/login");
  }

  return (
    <main className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8 sm:py-12">
      <div className="mb-8">
        <p className="mb-2 text-xs font-semibold tracking-[0.14em] text-[var(--accent)]">MY ACCOUNT</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">마이페이지</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">계정과 이용 현황을 확인하세요.</p>
      </div>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-base">계정</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm">
            <User size={16} className="text-[var(--accent)]" />
            <span className="truncate">{email ?? "—"}</span>
          </div>
          <Button
            variant="outline"
            onClick={signOut}
            disabled={signingOut}
            className="w-full"
          >
            <LogOut size={15} /> 로그아웃
          </Button>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-base">베타 이용 현황</CardTitle>
          <p className="text-xs text-[var(--muted)]">
            베타 기간에는 가입자에게 AI 생성을 무제한 제공해요.
          </p>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {(
            [
              "포즈 생성",
              "컨셉아트",
            ] as const
          ).map((label) => (
            <div
              key={label}
              className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
            >
              <span className="flex items-center gap-2 text-sm text-[var(--muted)]">
                <Gift size={16} className="text-[var(--accent)]" /> {label}
              </span>
              <span className="text-sm font-semibold tabular-nums">
                {quota?.unlimited ? "무제한" : "—"}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">크레딧 충전</CardTitle>
          <p className="text-xs text-[var(--muted)]">
            결제는 로그인한 계정에 귀속되며, 결제 내역은 계정별로 기록됩니다.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <span className="flex items-center gap-2 text-sm text-[var(--muted)]">
              <Coins size={16} className="text-[var(--accent)]" /> 보유 크레딧
            </span>
            <span className="text-sm font-semibold tabular-nums">
              {credits.toLocaleString()}
            </span>
          </div>
          <Link href="/charge" className="block">
            <Button variant="outline" className="w-full">
              <CreditCard size={15} /> 충전하러 가기
            </Button>
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
