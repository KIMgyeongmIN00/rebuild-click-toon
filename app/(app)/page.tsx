import type { Metadata } from "next";
import { HomeView } from "@/components/home/home-view";
import { homeFaq, HomeFaq } from "@/components/home/home-faq";
import { readServicePolicy } from "@/lib/server/service-policy";
import type { ServicePolicy } from "@/lib/service-policy";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL, jsonLd, pageOpenGraph } from "@/lib/seo/site";

/** Made for each visit: the first feed page holds the current ranking and the visitor's own likes. */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  alternates: { canonical: "/" },
  openGraph: pageOpenGraph("/", SITE_TITLE, SITE_DESCRIPTION),
};

const structuredData = (policy: ServicePolicy) => ({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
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
        { "@type": "Offer", name: "무료", price: 0, priceCurrency: "KRW", description: `가입 시 무료 생성 ${policy.freeGenerations}회, 쓴 1회는 ${policy.freeReturnHours}시간 뒤 회복` },
      ],
    },
    {
      "@type": "FAQPage",
      mainEntity: homeFaq(policy).map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: { "@type": "Answer", text: item.a },
      })),
    },
  ],
});

/** Waits next to the feed, not before it. */
async function StructuredData() {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structuredData(await readServicePolicy())) }} />;
}

/** Home (S01): metadata, structured data and the first feed page; the interactive view is a client component. */
export default function HomePage() {
  return (
    <>
      <StructuredData />
      <HomeView faq={<HomeFaq />} />
    </>
  );
}
