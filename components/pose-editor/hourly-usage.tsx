"use client";
import { useEffect, useState } from "react";

type Usage = { exempt: boolean; generation: { used: number; nextAt: string | null }; reference: { used: number; nextAt: string | null } };

export function HourlyUsage({ kind }: { kind: "generation" | "reference" }) {
  const [usage, setUsage] = useState<Usage | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = () => { void fetch("/api/hourly-usage", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((data) => { if (active) setUsage(data); }).catch(() => { if (active) setUsage(null); }); };
    refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("clicktoon:hourly-usage", refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("clicktoon:hourly-usage", refresh); };
  }, []);
  useEffect(() => {
    const next = usage?.[kind].nextAt;
    if (!next || usage?.exempt) return;
    const delay = new Date(next).getTime() - Date.now();
    if (!Number.isFinite(delay) || delay <= 0) return;
    const timer = window.setTimeout(() => window.dispatchEvent(new Event("clicktoon:hourly-usage")), delay + 250);
    return () => window.clearTimeout(timer);
  }, [usage, kind]);
  if (!usage) return <p className="text-xs text-[var(--muted)]">시간당 이용 현황을 불러오는 중이거나 확인할 수 없어요.</p>;
  if (usage.exempt) return <p className="text-xs text-[var(--muted)]">테스트 계정 · 시간당 횟수 제한 없음</p>;
  const current = usage[kind];
  const next = current.nextAt ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(current.nextAt)) : null;
  return <p className="text-xs text-[var(--muted)]">최근 1시간 {Math.max(0, 3 - current.used)}/3회 남음{next ? ` · 다음 1회 복구 ${next} (한국시간)` : ""}. 요청마다 60분 후 1회씩 복구돼요.</p>;
}
