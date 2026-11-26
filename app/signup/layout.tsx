import type { Metadata } from "next";

// 계정·결제·관리·내부 도구 화면은 검색 결과에 노출하지 않는다.
export const metadata: Metadata = { title: "회원가입", robots: { index: false, follow: true } };

export default function NoIndexLayout({ children }: { children: React.ReactNode }) {
  return children;
}
