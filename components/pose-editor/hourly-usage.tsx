"use client";
import { useT } from "@/lib/i18n/client";
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { hourlyUsageQuery, queryKeys } from "@/lib/data/queries";
import { useHydrated } from "@/lib/ui/use-hydrated";

/** Hourly limits from the shared cache; every place showing them shares one fetch. */
export function HourlyUsage({ kind }: { kind: "generation" | "reference" | "character" }) {
  const t = useT();
  const client = useQueryClient();
  const hydrated = useHydrated();
  const cached = useQuery(hourlyUsageQuery).data ?? null;
  const usage = hydrated ? cached : null;
  // Requests elsewhere announce a change; refresh then.
  useEffect(() => {
    const refresh = () => void client.invalidateQueries({ queryKey: queryKeys.hourlyUsage });
    window.addEventListener("clicktoon:hourly-usage", refresh);
    return () => window.removeEventListener("clicktoon:hourly-usage", refresh);
  }, [client]);
  // Refresh the moment the next use comes back.
  useEffect(() => {
    const next = usage?.[kind]?.nextAt;
    if (!next || usage?.exempt) return;
    const delay = new Date(next).getTime() - Date.now();
    if (!Number.isFinite(delay) || delay <= 0) return;
    const timer = window.setTimeout(() => window.dispatchEvent(new Event("clicktoon:hourly-usage")), delay + 250);
    return () => window.clearTimeout(timer);
  }, [usage, kind]);
  if (!usage) return <p className="text-xs text-[var(--muted)]">{t("이용 현황을 불러오는 중이거나 확인할 수 없어요.")}</p>;
  if (usage.exempt) return <p className="text-xs text-[var(--muted)]">{t("{0} 횟수 제한 없음 (테스트 · 관리자 계정)", kind === "character" ? t("등록") : t("시간당"))}</p>;
  const current = usage[kind];
  if (!current) return null;
  const limit = current.limit ?? 3;
  const next = current.nextAt ? new Intl.DateTimeFormat(t.tag, { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(current.nextAt)) : null;
  if (kind === "character") return <p className="text-xs text-[var(--muted)]">{t("캐릭터 등록 {0}/{1}회 남음{2}", Math.max(0, limit - current.used), limit, next ? t(" · {0}에 모두 다시 채워져요 (한국시간)", t(next)) : t(" · 첫 등록 뒤 24시간마다 다시 채워져요"))}</p>;
  return <p className="text-xs text-[var(--muted)]">{t("최근 1시간 {0}/{1}회 남음{2}. 요청마다 60분 후 1회씩 복구돼요.", Math.max(0, limit - current.used), limit, next ? t(" · 다음 1회 복구 {0} (한국시간)", t(next)) : "")}</p>;
}
