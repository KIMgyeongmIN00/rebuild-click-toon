import Link from "next/link";
import { POLICY_EFFECTIVE_DATE } from "@/lib/legal/business";
import type { Translate } from "@/lib/i18n/translate";

export type PolicySection = { id?: string; title: string; body: (string | { table: string[][] })[] };

/** Under the heading of a translated document: the Korean one is what was written and agreed to. */
export function TranslationNote({ t }: { t: Translate }) {
  return t.locale === "ko" ? null : <p className="mt-2 text-sm text-[var(--muted)]">{t("이 문서는 이해를 돕기 위한 번역본입니다. 한국어 원문과 다른 부분이 있으면 한국어 원문을 따릅니다.")}</p>;
}

/** Shared layout for 이용약관 · 개인정보 처리방침 · 환불 정책 · 쿠키 정책. The texts are Korean; `t` (getPolicyT) puts them in the visitor's language. */
export function PolicyDocument({ title, intro, sections, t }: { title: string; intro?: string; sections: PolicySection[]; t: Translate }) {
  return (
    <main className="mx-auto w-full max-w-3xl space-y-8 px-5 py-10 sm:px-8 sm:py-12">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t(title)}</h1>
        <p className="text-sm text-[var(--muted)]">{t("시행일: {0}", t(POLICY_EFFECTIVE_DATE))}</p>
        <TranslationNote t={t} />
        {intro && <p className="text-sm leading-relaxed">{t(intro)}</p>}
      </header>
      <nav aria-label={t("목차")} className="rounded-lg bg-[var(--surface)] p-4 text-sm">
        <ol className="grid gap-1 sm:grid-cols-2">
          {sections.map((section, index) => (
            <li key={section.title}><a href={`#s${index + 1}`} className="text-[var(--muted)] hover:text-[var(--foreground)] hover:underline">{t(section.title)}</a></li>
          ))}
        </ol>
      </nav>
      {sections.map((section, index) => (
        <section key={section.title} id={section.id ?? `s${index + 1}`} aria-labelledby={`h${index + 1}`} className="scroll-mt-20 space-y-3">
          <h2 id={`h${index + 1}`} className="text-base font-semibold">{t(section.title)}</h2>
          {section.body.map((item, line) => typeof item === "string"
            ? <p key={line} className="text-sm leading-relaxed text-[var(--foreground)]/90">{t(item)}</p>
            : (
              <div key={line} className="overflow-x-auto rounded-lg border border-[var(--border)]">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="bg-[var(--surface-2)]"><tr>{item.table[0].map((cell) => <th key={cell} scope="col" className="p-3 font-semibold">{t(cell)}</th>)}</tr></thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {item.table.slice(1).map((row) => <tr key={row.join("|")}>{row.map((cell, column) => <td key={column} className="p-3 align-top">{t(cell)}</td>)}</tr>)}
                  </tbody>
                </table>
              </div>
            ))}
        </section>
      ))}
      <p className="border-t border-[var(--border)] pt-6 text-xs text-[var(--muted)]">
        {t("함께 보기:")} <Link href="/policy/terms" className="underline">{t("이용약관")}</Link> · <Link href="/policy/privacy" className="underline">{t("개인정보 처리방침")}</Link> · <Link href="/policy/refund" className="underline">{t("환불 정책")}</Link> · <Link href="/policy/cookies" className="underline">{t("쿠키 정책")}</Link>
      </p>
    </main>
  );
}
