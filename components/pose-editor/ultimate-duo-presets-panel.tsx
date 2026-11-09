"use client";

import { DUO_GROUPS } from "./duo-presets";
import { ULTIMATE_DUO_PRESETS } from "./ultimate-duo-presets";

export function UltimateDuoPresetsPanel({ figureCount, onApply }: { figureCount: number; onApply: (id: string) => void }) {
  return <div className="space-y-3">
    <div className="flex items-center justify-between">
      <span className="text-[10px] uppercase tracking-wide text-[var(--muted)]">2인 구도 프리셋</span>
      {figureCount > 2 && <span className="text-[9px] text-[var(--muted)]">앞의 두 인물에 적용</span>}
    </div>
    {figureCount < 2 && <p className="rounded-md border border-dashed border-[var(--border)] p-2.5 text-[11px] text-[var(--muted)]">상대역이 자동으로 추가됩니다. 추가된 인물에 캐릭터를 배정해주세요.</p>}
    <p className="text-[10px] text-[var(--muted)]">포즈를 적용한 뒤 손과 인물 간 접촉을 직접 조정해주세요.</p>
    {DUO_GROUPS.map((group) => <div key={group}>
      <div className="mb-1 text-[10px] font-medium text-[var(--muted)]">{group}</div>
      <div className="space-y-1">{ULTIMATE_DUO_PRESETS.filter((item) => item.group === group).map((item) => <button key={item.id} type="button" onClick={() => onApply(item.id)} title={item.hint} className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-left transition hover:border-[var(--accent)]"><span className="block text-xs text-[var(--foreground)]">{item.label}</span><span className="block text-[10px] text-[var(--muted)]">{item.hint}</span></button>)}</div>
    </div>)}
  </div>;
}
