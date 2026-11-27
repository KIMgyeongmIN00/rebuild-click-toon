"use client";

import Link from "next/link";
import { AGREEMENTS, type AgreementId } from "@/lib/legal/agreements";

/** Agreement checkboxes: required items marked (필수), the photo consent (선택). Nothing starts checked. */
export function AgreementFields({ value, onChange }: { value: Record<AgreementId, boolean>; onChange: (next: Record<AgreementId, boolean>) => void }) {
  const all = AGREEMENTS.every((item) => value[item.id]);
  return (
    <fieldset className="space-y-2 rounded-2xl border border-[var(--border)] p-4">
      <legend className="px-1 text-xs font-medium">약관 동의</legend>
      <label className="flex items-center gap-2 border-b border-[var(--border)] pb-2 text-sm font-medium">
        <input type="checkbox" checked={all} onChange={(event) => onChange(Object.fromEntries(AGREEMENTS.map((item) => [item.id, event.target.checked])) as Record<AgreementId, boolean>)} />
        모두 동의해요 <span className="text-[11px] font-normal text-[var(--muted)]">(선택 항목 포함)</span>
      </label>
      {AGREEMENTS.map((item) => (
        <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={value[item.id]} onChange={(event) => onChange({ ...value, [item.id]: event.target.checked })} />
            <span><span className={item.required ? "text-[var(--accent)]" : "text-[var(--muted)]"}>{item.required ? "(필수)" : "(선택)"}</span> {item.label}</span>
          </label>
          {item.href && <Link href={item.href} target="_blank" className="shrink-0 text-[var(--muted)] underline underline-offset-2">보기</Link>}
        </div>
      ))}
      <p className="text-[11px] text-[var(--muted)]">만 14세 미만은 가입할 수 없어요. 사진 처리 동의는 사진에서 자세 가져오기를 처음 쓸 때 다시 받을 수 있어요.</p>
    </fieldset>
  );
}
