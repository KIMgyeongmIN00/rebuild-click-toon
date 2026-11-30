import type { Metadata } from "next";
import { HomeView } from "@/components/home/home-view";
import { HOME_FAQ, HomeFaq } from "@/components/home/home-faq";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL, jsonLd, pageOpenGraph } from "@/lib/seo/site";
import { PLANS } from "@/lib/payments/monthly-plans";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  alternates: { canonical: "/" },
  openGraph: pageOpenGraph("/", SITE_TITLE, SITE_DESCRIPTION),
};

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      // TODO(seo): url → BRAND_URL (lib/seo/site.ts) once the clicktoon.site landing page is live.
      url: SITE_URL,
      logo: `${SITE_URL}/brand/clicktoon-logo-original.png`,
      sameAs: [] as string[],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: SITE_URL,
      inLanguage: "ko-KR",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      name: SITE_NAME,
      url: SITE_URL,
      applicationCategory: "DesignApplication",
      operatingSystem: "Web",
      inLanguage: "ko-KR",
      description: SITE_DESCRIPTION,
      publisher: { "@id": `${SITE_URL}/#organization` },
      offers: [
        { "@type": "Offer", name: "무료", price: 0, priceCurrency: "KRW", description: "가입 시 무료 생성 10회, 쓴 1회는 24시간 뒤 회복" },
        ...PLANS.map((plan) => ({
          "@type": "Offer", name: plan.name, price: plan.price, priceCurrency: "KRW",
          // Payments are open to everyone (PAYAPP_OPEN=all, 2026-11-28).
          availability: "https://schema.org/InStock",
          description: `1개월 이용권 · ${plan.credits.toLocaleString("ko-KR")} 크레딧(포즈 생성 1회 20크레딧) · 부가세 포함`,
        })),
      ],
    },
    {
      "@type": "FAQPage",
      mainEntity: HOME_FAQ.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: { "@type": "Answer", text: item.a },
      })),
    },
  ],
};

/** Home (S01): server shell for metadata and structured data; the interactive view is a client component. */
export default function HomePage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structuredData) }} />
      <HomeView faq={<HomeFaq />} />
    </>
  );
}
