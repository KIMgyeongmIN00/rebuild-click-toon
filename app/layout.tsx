import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import { Toaster } from "sonner";
import "./fonts/pretendard/pretendard.css";
import "./globals.css";
import { AnalyticsProvider } from "@/components/analytics-provider";
import { SessionSync } from "@/components/session-sync";
import { GoogleTag } from "@/components/google-tag";
import { CookieConsent } from "@/components/cookie-consent";
import { SITE_DESCRIPTION, SITE_KEYWORDS, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/seo/site";

// Body text is Pretendard (app/fonts/pretendard): 92 pieces, and the browser fetches only the ones
// whose characters are on the page. Mono is for code-like values only, so it is not preloaded.
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  preload: false,
});

// 검색엔진 인증값은 빌드 시점 환경 변수로 넣는다(값이 없으면 태그를 내보내지 않는다).
const naverVerification = process.env.NEXT_PUBLIC_NAVER_SITE_VERIFICATION;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: `%s | ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: SITE_KEYWORDS,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "ko_KR",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large" } },
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || undefined,
    other: naverVerification ? { "naver-site-verification": naverVerification } : undefined,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ko"
      className={`${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-dvh flex flex-col font-sans">
        {children}
        <SessionSync />
        <AnalyticsProvider />
        <GoogleTag />
        <CookieConsent />
        <Toaster theme="light" position="bottom-right" richColors style={{ fontFamily: "inherit" }} />
      </body>
    </html>
  );
}
