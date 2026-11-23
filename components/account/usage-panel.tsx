"use client";

import { useQuery } from "@tanstack/react-query";
import { Gift } from "lucide-react";
import { HourlyUsage } from "@/components/pose-editor/hourly-usage";
import { quotaQuery } from "@/lib/data/queries";

/** Beta usage: free generation and the hourly limits. */
export function UsagePanel() {
  const quota = useQuery(quotaQuery).data;
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">베타 이용 현황</h2>
        <p className="text-xs text-[var(--muted)]">베타 기간에는 가입자에게 AI 생성을 무제한 제공해요.</p>
        {(["포즈 생성", "컨셉아트"] as const).map((label) => (
          <div key={label} className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <span className="flex items-center gap-2 text-sm text-[var(--muted)]"><Gift size={16} className="text-[var(--accent)]" aria-hidden="true" /> {label}</span>
            <span className="text-sm font-semibold tabular-nums">{quota?.unlimited ? "무제한" : "—"}</span>
          </div>
        ))}
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">시간당 횟수</h2>
        <div className="space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <p className="text-xs font-medium">이미지 생성</p>
          <HourlyUsage kind="generation" />
          <p className="pt-2 text-xs font-medium">사진 분석</p>
          <HourlyUsage kind="reference" />
        </div>
      </section>
    </div>
  );
}
