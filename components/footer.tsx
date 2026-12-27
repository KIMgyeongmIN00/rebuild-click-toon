import Link from "next/link";
import { BUSINESS } from "@/lib/legal/business";

const DETAILS = [
  { label: "상호", value: BUSINESS.legalName },
  { label: "대표", value: BUSINESS.representative },
  { label: "사업자등록번호", value: BUSINESS.registrationNumber },
  { label: "통신판매업 신고번호", value: BUSINESS.mailOrderNumber },
  { label: "주소", value: BUSINESS.address },
  { label: "전화", value: BUSINESS.phone },
  { label: "이메일", value: BUSINESS.email },
  { label: "호스팅 제공자", value: BUSINESS.hosting },
];

const POLICIES = [
  { href: "/policy/terms", label: "이용약관" },
  { href: "/policy/privacy", label: "개인정보 처리방침", strong: true },
  { href: "/policy/refund", label: "환불 정책" },
  { href: "/policy/cookies", label: "쿠키 정책" },
  { href: "/policy/photo", label: "사진 처리 안내" },
];

/** `base` prefixes the policy links (www links to the app host); `flush` fills the parent's column instead of its own. */
export function Footer({ base = "", flush = false }: { base?: string; flush?: boolean }) {
  return (
    <footer className={`border-t border-[var(--border)] bg-[var(--background)] py-8 text-sm text-[var(--muted)] ${flush ? "" : "px-6"}`}>
      <div className={`flex flex-col gap-3 ${flush ? "" : "mx-auto max-w-5xl"}`}>
        <span className="font-semibold text-[var(--foreground)]">{BUSINESS.serviceName}</span>
        {/* 결제 관련 정책과 사업자 정보는 도달 경로가 없으면 게시하지 않은 것과 같다. 항상 노출한다. */}
        <nav aria-label="약관 및 정책" className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {POLICIES.map((item) => (
            <Link key={item.href} href={base + item.href}
              className={`underline-offset-2 transition hover:text-[var(--foreground)] hover:underline ${item.strong ? "font-semibold text-[var(--foreground)]" : "text-[var(--muted)]"}`}>
              {item.label}
            </Link>
          ))}
        </nav>
        <dl className="flex flex-col gap-1 text-xs sm:flex-row sm:flex-wrap sm:gap-x-5 sm:gap-y-1">
          {DETAILS.map((item) => (
            <div key={item.label} className="flex gap-1">
              <dt>{item.label}</dt>
              <dd className="text-[var(--foreground)]">{item.label === "이메일" ? <a href={`mailto:${item.value}`} className="hover:underline">{item.value}</a> : item.value}</dd>
            </div>
          ))}
          <a href={BUSINESS.ftcLookupUrl} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:text-[var(--foreground)] hover:underline">사업자정보 확인</a>
        </dl>
        <span className="text-xs">© {new Date().getFullYear()} {BUSINESS.serviceName}. All rights reserved.</span>
      </div>
    </footer>
  );
}
