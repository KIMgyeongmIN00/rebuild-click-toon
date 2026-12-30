import type { Metadata } from "next";

export const metadata: Metadata = { title: "내 그림체", robots: { index: false, follow: false } };

export default function NoIndexLayout({ children }: { children: React.ReactNode }) {
  return children;
}
