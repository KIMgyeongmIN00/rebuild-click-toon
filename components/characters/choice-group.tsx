"use client";
import { useT } from "@/lib/i18n/client";
import { useEffect, useId, useRef, useState } from "react";
import { Check, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";
import { Input } from "@/components/ui/input";
import { useDialogFocus } from "@/lib/ui/use-dialog-focus";
import { CUSTOM_MAX, DETAIL_MAX, GROUPS, HAIR_COLORS, choiceOf, optionsOf, outfitOptions, setCustom, setDetail, toggle } from "@/lib/characters/creation";
import type { Creation, CreationKey } from "@/types/character";
import { cn } from "@/lib/utils";

/** One question of 캐릭터 만들기: the listed answers, 기타 for a typed one, and an optional detail. */
export function ChoiceGroup({ id, creation, onChange }: { id: CreationKey; creation: Creation; onChange: (next: Creation) => void }) {
  const t = useT();
  const group = GROUPS[id];
  const choice = choiceOf(creation, id);
  const [all, setAll] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [editing, setEditing] = useState<{ previous?: string } | null>(null);
  const picked = choice.picks.length + choice.custom.length > 0;
  const state = (on: boolean) => group.multi ? { "aria-pressed": on } : { role: "radio", "aria-checked": on };
  // A pick from another genre stays visible after the list is folded again.
  const listed = optionsOf(id, creation, all);
  const options = [...listed, ...choice.picks.filter((value) => !listed.includes(value))];
  const notes = id === "outfit" ? new Map(outfitOptions(creation, true).map(({ label, note }) => [label, note])) : null;
  const genre = creation.genre?.picks[0];
  const chip = "min-h-9 px-4 text-sm";

  return (
    <section className="space-y-2" aria-label={t(group.label)}>
      <h3 className="text-sm font-semibold">{t(group.label)}{group.hint && <span className="ml-2 text-xs font-normal text-[var(--muted)]">{t(group.hint)}</span>}</h3>
      <div role={group.multi ? "group" : "radiogroup"} aria-label={t(group.label)} className={notes ? "grid grid-cols-2 gap-2 sm:grid-cols-3" : "flex flex-wrap gap-2"}>
        {options.map((value) => {
          const on = choice.picks.includes(value);
          const pick = () => onChange(toggle(creation, id, value));
          if (notes) return (
            <ChoiceButton key={value} look="card" selected={on} {...state(on)} onClick={pick} className="flex flex-col gap-1 p-3 text-left">
              <span className={cn("text-sm", on ? "font-semibold text-[var(--accent)]" : "font-medium")}>{t(value)}</span>
              <span className="break-keep text-[11px] text-[var(--muted)]">{t(notes.get(value))}</span>
            </ChoiceButton>
          );
          return (
            <ChoiceButton key={value} look="chip" selected={on} {...state(on)} onClick={pick} className={chip}>
              {id === "hairColor" && <span aria-hidden="true" className="h-4 w-4 rounded-full border border-[var(--border)]" style={{ background: HAIR_COLORS[value as keyof typeof HAIR_COLORS] }} />}
              {t(value)}
            </ChoiceButton>
          );
        })}
        {choice.custom.map((value) => (
          <ChoiceButton key={`custom-${value}`} look={notes ? "card" : "chip"} selected {...state(true)} aria-label={t("{0} 고치기", value)} onClick={() => setEditing({ previous: value })}
            className={notes ? "flex flex-col gap-1 p-3 text-left text-sm font-semibold text-[var(--accent)]" : chip}>{value}</ChoiceButton>
        ))}
        <ChoiceButton look={notes ? "card" : "chip"} selected={false} aria-haspopup="dialog" aria-label={t("{0} 직접 입력", t(group.label))} onClick={() => setEditing({})}
          className={notes ? "flex flex-col gap-1 border-dashed p-3 text-left" : chip}>
          <span className="inline-flex items-center gap-1 text-sm"><Pencil size={12} aria-hidden="true" />{t("기타")}</span>
          {notes && <span className="text-[11px] text-[var(--muted)]">{t("원하는 옷을 직접 적기")}</span>}
        </ChoiceButton>
      </div>
      {genre && (id === "job" || id === "outfit") && (
        <Button variant="link" size="text" type="button" className="mr-4 min-h-8 text-xs" onClick={() => setAll(!all)}>
          {all ? t("{0} 제안만 보기", t(genre)) : id === "job" ? t("다른 장르 직업도 보기") : t("다른 장르 옷도 보기")}
        </Button>
      )}
      {picked && (detailOpen || choice.detail ? (
        <div className="relative">
          <Input value={choice.detail ?? ""} maxLength={DETAIL_MAX} aria-label={t("{0} 디테일", t(group.label))} placeholder={t("더 자세히 적어 주세요 (선택)")} className="h-10 pr-16"
            onChange={(event) => onChange(setDetail(creation, id, event.target.value))} />
          <span className="pointer-events-none absolute right-3 top-3 text-[11px] text-[var(--muted)]">{(choice.detail ?? "").length}/{DETAIL_MAX}</span>
        </div>
      ) : (
        <Button variant="link" size="text" type="button" className="min-h-8 text-xs" aria-label={t("{0} 디테일 적기", t(group.label))} onClick={() => setDetailOpen(true)}>{t("+ 디테일 적기 (선택)")}</Button>
      ))}
      {editing && <CustomDialog label={t(group.label)} initial={editing.previous ?? ""} onClose={() => setEditing(null)}
        onSave={(text) => { onChange(setCustom(creation, id, text, editing.previous)); setEditing(null); }} />}
    </section>
  );
}

function CustomDialog({ label, initial, onSave, onClose }: { label: string; initial: string; onSave: (text: string) => void; onClose: () => void }) {
  const t = useT();
  const [text, setText] = useState(initial);
  const dialog = useRef<HTMLFormElement>(null);
  const title = useId();
  useDialogFocus(dialog, true);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[var(--backdrop)] sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <form ref={dialog} role="dialog" aria-modal="true" aria-labelledby={title} onSubmit={(event) => { event.preventDefault(); if (text.trim() || initial) onSave(text); }}
        className="w-full max-w-md rounded-t-xl bg-[var(--background)] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-xl sm:pb-6">
        <h2 id={title} className="text-lg font-semibold tracking-tight">{t("{0} 직접 입력", t(label))}</h2>
        <p className="mb-4 mt-1 text-sm text-[var(--muted)]">{initial ? t("고치거나, 비우고 저장하면 삭제돼요.") : t("목록에 없는 내용을 적어 주세요.")}</p>
        <Input value={text} maxLength={CUSTOM_MAX} aria-label={t("{0} 직접 입력", t(label))} onChange={(event) => setText(event.target.value)} className="h-10" />
        <div className="mt-4 flex items-center gap-2">
          <span className="mr-auto text-xs text-[var(--muted)]">{t("{0}/{1}자", text.length, CUSTOM_MAX)}</span>
          <Button type="button" variant="outline" size="lg" onClick={onClose}>{t("취소")}</Button>
          <Button type="submit" size="lg" disabled={!text.trim() && !initial}>{initial ? t("저장") : t("추가")}</Button>
        </div>
      </form>
    </div>
  );
}

export function StepDots({ labels, step, onStep }: { labels: string[]; step: number; onStep: (step: number) => void }) {
  const t = useT();
  return (
    <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs" aria-label={t("진행 단계")}>
      {labels.map((label, i) => (
        <li key={label} aria-current={i === step ? "step" : undefined}>
          <Button variant="plain" type="button" disabled={i >= step} onClick={() => onStep(i)} aria-label={t("{0}단계 {1}{2}", i + 1, t(label), i < step ? t("로 돌아가기") : "")} className="flex min-h-8 items-center gap-2 disabled:opacity-100">
            <span className={cn("flex h-6 w-6 items-center justify-center rounded-full border text-[11px]", i <= step ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]" : "border-[var(--border)] text-[var(--muted)]")}>
              {i < step ? <Check size={12} aria-hidden="true" /> : i + 1}
            </span>
            <span className={cn(i === step ? "font-semibold" : "hidden text-[var(--muted)] sm:inline")}>{t(label)}</span>
          </Button>
        </li>
      ))}
    </ol>
  );
}
