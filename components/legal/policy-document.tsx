import Link from "next/link";
import { POLICY_EFFECTIVE_DATE } from "@/lib/legal/business";

export type PolicySection = { id?: string; title: string; body: (string | { table: string[][] })[] };

/** Shared layout for 이용약관 · 개인정보 처리방침 · 환불 정책 · 쿠키 정책. */
export function PolicyDocument({ title, intro, sections }: { title: string; intro?: string; sections: PolicySection[] }) {
  return (
    <main className="mx-auto w-full max-w-3xl space-y-8 px-5 py-10 sm:px-8 sm:py-12">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-[var(--muted)]">시행일: {POLICY_EFFECTIVE_DATE}</p>
        {intro && <p className="text-sm leading-relaxed">{intro}</p>}
      </header>
      <nav aria-label="목차" className="rounded-2xl bg-[var(--surface)] p-4 text-sm">
        <ol className="grid gap-1 sm:grid-cols-2">
          {sections.map((section, index) => (
            <li key={section.title}><a href={`#s${index + 1}`} className="text-[var(--muted)] hover:text-[var(--foreground)] hover:underline">{section.title}</a></li>
          ))}
        </ol>
      </nav>
      {sections.map((section, index) => (
        <section key={section.title} id={section.id ?? `s${index + 1}`} aria-labelledby={`h${index + 1}`} className="scroll-mt-20 space-y-3">
          <h2 id={`h${index + 1}`} className="text-base font-semibold">{section.title}</h2>
          {section.body.map((item, line) => typeof item === "string"
            ? <p key={line} className="text-sm leading-relaxed text-[var(--foreground)]/90">{item}</p>
            : (
              <div key={line} className="overflow-x-auto rounded-xl border border-[var(--border)]">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="bg-[var(--surface-2)]"><tr>{item.table[0].map((cell) => <th key={cell} scope="col" className="p-2.5 font-semibold">{cell}</th>)}</tr></thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {item.table.slice(1).map((row) => <tr key={row.join("|")}>{row.map((cell, column) => <td key={column} className="p-2.5 align-top">{cell}</td>)}</tr>)}
                  </tbody>
                </table>
              </div>
            ))}
        </section>
      ))}
      <p className="border-t border-[var(--border)] pt-6 text-xs text-[var(--muted)]">
        함께 보기: <Link href="/policy/terms" className="underline">이용약관</Link> · <Link href="/policy/privacy" className="underline">개인정보 처리방침</Link> · <Link href="/policy/refund" className="underline">환불 정책</Link> · <Link href="/policy/cookies" className="underline">쿠키 정책</Link>
      </p>
    </main>
  );
}
