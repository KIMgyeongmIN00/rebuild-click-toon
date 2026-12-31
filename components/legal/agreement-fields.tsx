"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n/client";
import { AGREEMENTS, type Agreement, type Agreements } from "@/lib/legal/agreements";

/** Agreement checkboxes: required items marked (필수), the photo consent (선택). Nothing starts checked. */
export function AgreementFields({ value, onChange, items = AGREEMENTS }: { value: Agreements; onChange: (next: Agreements) => void; items?: readonly Agreement[] }) {
  const t = useT();
  const all = items.every((item) => value[item.id]);
  return (
    <fieldset className="space-y-2 rounded-lg border border-[var(--border)] p-4">
      <legend className="px-1 text-xs font-medium">{t("약관 동의")}</legend>
      <label className="flex items-center gap-2 border-b border-[var(--border)] pb-2 text-sm font-medium">
        <input type="checkbox" checked={all} onChange={(event) => onChange(Object.fromEntries(items.map((item) => [item.id, event.target.checked])))} />
        {t("모두 동의해요")} {items.some((item) => !item.required) && <span className="text-[11px] font-normal text-[var(--muted)]">{t("(선택 항목 포함)")}</span>}
      </label>
      {items.map((item) => (
        <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={value[item.id] === true} onChange={(event) => onChange({ ...value, [item.id]: event.target.checked })} />
            <span><span className={item.required ? "text-[var(--accent)]" : "text-[var(--muted)]"}>{item.required ? t("(필수)") : t("(선택)")}</span> {t(item.label)}</span>
          </label>
          {item.href && <Link href={item.href} target="_blank" className="shrink-0 text-[var(--muted)] underline underline-offset-2">{t("보기")}</Link>}
        </div>
      ))}
      {items.some((item) => item.id === "age14") && <p className="text-[11px] text-[var(--muted)]">{t("만 14세 미만은 가입할 수 없어요.")}</p>}
      {items.some((item) => item.id === "photo") && <p className="text-[11px] text-[var(--muted)]">{t("사진 처리 동의는 사진에서 자세 가져오기를 처음 쓸 때 다시 받을 수 있어요.")}</p>}
    </fieldset>
  );
}
