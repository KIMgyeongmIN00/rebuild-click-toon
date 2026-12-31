"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PAGES = [
  ["/admin/policy", "운영 정책"],
  ["/admin/payments", "결제"],
  ["/admin/generations", "생성 작업"],
  ["/admin/ai-usage", "AI 사용량"],
  ["/admin/feedback", "결과 피드백"],
  ["/admin/images", "이미지"],
] as const;

export function AdminNav() {
  const path = usePathname();
  return (
    <nav aria-label="관리자 메뉴" className="mx-auto flex max-w-6xl flex-wrap gap-1 px-4 pt-6 sm:px-6">
      {PAGES.map(([href, label]) => (
        <Link key={href} href={href} prefetch={false} aria-current={path === href ? "page" : undefined}
          className="rounded-md px-3 py-2 text-sm text-[var(--muted)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 aria-[current=page]:bg-[var(--accent)]/10 aria-[current=page]:font-medium aria-[current=page]:text-[var(--accent)]">
          {label}
        </Link>
      ))}
    </nav>
  );
}
