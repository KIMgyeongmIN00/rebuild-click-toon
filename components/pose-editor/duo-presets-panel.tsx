"use client";
import { useT } from "@/lib/i18n/client";
import { useMemo } from "react";
import { DUO_GROUPS, duoPresetsByGroup } from "./duo-presets";
import { Button } from "@/components/ui/button";

// 2인 장면 프리셋. 뼈뿐 아니라 두 피규어의 배치와 방향까지 한 번에 잡는다.
export function DuoPresetsPanel({
  figureCount,
  onApply,
}: {
  figureCount: number;
  onApply: (id: string) => void;
}) {
  const t = useT();
  const grouped = useMemo(() => duoPresetsByGroup(), []);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-[10px] uppercase text-[var(--muted)]">
          {t("2인 구도 프리셋")}
        </div>
        {figureCount > 2 && (
          <span className="text-[9px] text-[var(--muted)]">
            {t("앞의 두 피규어에 적용")}
          </span>
        )}
      </div>

      {figureCount < 2 && (
        <div className="rounded-md bg-[var(--surface-2)] p-3 text-[11px] text-[var(--muted)]">
          {t("누르면 상대역 피규어가 자동으로 추가됩니다. 추가된 피규어에 캐릭터를 배정해주세요.")}
        </div>
      )}

      {DUO_GROUPS.map((g) => (
        <div key={g}>
          <div className="mb-1 text-[10px] font-medium text-[var(--muted)]">
            {t(g)}
          </div>
          <div className="space-y-1">
            {grouped[g].map((p) => (
              <Button variant="plain"
                key={p.id}
                type="button"
                onClick={() => onApply(p.id)}
                title={t(p.hint)}
                className="w-full rounded-md bg-[var(--surface-2)] px-3 py-2 text-left transition hover:bg-[var(--accent)]/15"
              >
                <span className="block text-xs text-[var(--foreground)]">
                  {t(p.label)}
                </span>
                <span className="block text-[10px] text-[var(--muted)]">
                  {t(p.hint)}
                </span>
              </Button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
