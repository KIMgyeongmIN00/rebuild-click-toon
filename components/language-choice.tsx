"use client";

import { ChoiceButton } from "@/components/ui/choice-button";
import { useLocaleChoice } from "@/lib/i18n/client";
import { LOCALES, LOCALE_NAMES } from "@/lib/i18n/locale";

/** 한국어 · English · 日本語. Each name stays in its own language, so it can be found from any other. */
export function LanguageChoice() {
  const { locale, choose, switching } = useLocaleChoice();
  if (!choose) return null;
  return (
    <div role="group" aria-label="Language" className="grid grid-cols-3 gap-1 border-t border-[var(--border)] px-4 py-3">
      {LOCALES.map((id) => (
        <ChoiceButton key={id} look="cell" role="menuitemradio" lang={id} selected={locale === id} aria-checked={locale === id} disabled={switching} onClick={() => { if (id !== locale) choose(id); }} className="min-h-10">{LOCALE_NAMES[id]}</ChoiceButton>
      ))}
    </div>
  );
}
