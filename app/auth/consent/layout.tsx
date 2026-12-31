import type { Metadata } from "next";
import { Localized } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "서비스 이용 동의", robots: { index: false, follow: false } };

export default function ConsentLayout({ children }: { children: React.ReactNode }) {
  return <Localized>{children}</Localized>;
}
