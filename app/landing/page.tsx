import type { Metadata } from "next";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import { Footer } from "@/components/footer";
import { buttonVariants } from "@/components/ui/button";
import { PLANS } from "@/lib/payments/monthly-plans";
import { FAQ, Faq } from "./faq";
import { BRAND_URL, SITE_NAME, SITE_URL, jsonLd, pageOpenGraph } from "@/lib/seo/site";

export const dynamic = "error";

const home = BRAND_URL + "/";
const title = "클릭툰(ClickToon) | 내 캐릭터로 AI 웹툰 한 컷 만들기";
const description = "클릭툰은 마음에 드는 구도와 그림 스타일을 골라 내 캐릭터로 웹툰 한 컷을 만드는 AI 작화 도구입니다. 기본 포즈나 다른 작가가 공유한 구도를 가져오고, 원하면 3D 마네킹으로 직접 조정할 수 있어요.";

const prices = PLANS.map((plan) => plan.price);
const lowPrice = Math.min(...prices), highPrice = Math.max(...prices);

const organization = { "@id": SITE_URL + "/#organization" };
const graph = [
  { ...organization, "@type": "Organization", name: SITE_NAME, url: BRAND_URL, logo: SITE_URL + "/brand/clicktoon-logo-original.png" },
  { "@type": "WebSite", "@id": home + "#website", name: SITE_NAME, alternateName: "ClickToon", url: home, inLanguage: "ko-KR", publisher: organization },
  { "@type": "SoftwareApplication", name: SITE_NAME, url: SITE_URL, description, publisher: organization,
    applicationCategory: "DesignApplication", operatingSystem: "Web",
    offers: [
      { "@type": "Offer", price: 0, priceCurrency: "KRW", description: "가입 시 무료 생성 가능" },
      { "@type": "AggregateOffer", lowPrice, highPrice, priceCurrency: "KRW", offerCount: PLANS.length, description: "1개월 이용권 · 부가세 포함" },
    ] },
  { "@type": "FAQPage", mainEntity: FAQ.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })) },
];

export const metadata: Metadata = {
  metadataBase: new URL(BRAND_URL),
  title: { absolute: title },
  description,
  alternates: { canonical: home },
  openGraph: pageOpenGraph(home, title, description),
  twitter: { card: "summary_large_image", title, description },
};

const examples = [
  ["action", "밤거리 위로 뛰어오른 하루의 컬러 액션 장면"],
  ["punch", "주먹을 뻗는 하루의 흑백 만화 장면"],
  ["squat", "강가에 쪼그려 앉은 하루의 수채화 장면"],
];

export default function LandingPage() {
  return (
    <div className="mx-auto flex w-[88%] max-w-[1140px] flex-1 flex-col break-keep">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd({ "@context": "https://schema.org", "@graph": graph }) }} />
      <div className="flex min-h-dvh flex-col">
        <header className="flex items-center justify-between border-b border-border py-2.5 md:py-5">
          <strong className="text-2xl tracking-tight text-accent">{SITE_NAME}</strong>
          <a href={`${SITE_URL}/pricing`} className="text-sm hover:underline">요금제</a>
        </header>
        <main className="grid flex-1 content-center items-center gap-4 py-4 md:grid-cols-[1fr_1.15fr] md:gap-[5%] md:py-8">
          <div>
            <h1 className="text-[clamp(30px,8.6vw,40px)] leading-tight font-bold tracking-tight md:text-[clamp(32px,4.1vw,58px)]">
              마음에 드는 장면을<br /><span className="text-accent">내 캐릭터로</span>
            </h1>
            <p className="mt-3 mb-5 max-w-[23em] leading-relaxed text-muted md:mt-6 md:mb-8 md:text-lg">
              기본 포즈나 다른 작가가 공유한 구도를 골라보세요. 그림 스타일을 선택하면 클릭툰 AI가 내 캐릭터로 웹툰 한 컷을 그려 줍니다.
            </p>
            <a href={`${SITE_URL}/#feed`} className={buttonVariants({ size: "lg", className: "rounded-md" })}>
              구도 둘러보기 <ArrowRight aria-hidden="true" />
            </a>
            <a href={`${SITE_URL}/workshop`} className="mt-3 block w-fit text-sm underline underline-offset-4 md:mt-4">
              3D 마네킹으로 직접 구도 잡기
            </a>
            <p className="mt-4 max-w-[30em] text-xs leading-relaxed text-muted md:mt-8 md:text-sm">
              AI 웹툰 작가를 위한 작화 도구 클릭툰(ClickToon). 가입하면 무료 사용권으로 바로 만들어 볼 수 있고, 유료 플랜은 1개월 이용권 {lowPrice.toLocaleString("ko-KR")}원부터 {highPrice.toLocaleString("ko-KR")}원까지(부가세 포함)예요.
            </p>
          </div>
          <figure aria-label="같은 캐릭터로 만든 웹툰 장면 예시"
            className="grid aspect-[1.32] w-full max-w-[clamp(180px,calc(100svh-430px),46svh)] grid-cols-[1.65fr_1fr] grid-rows-2 gap-1.5 justify-self-center overflow-hidden rounded-lg md:max-w-none">
            {examples.map(([pose, alt]) => (
              <Image key={pose} src={`/ex-feed/${pose}-haru.webp`} alt={alt} width={720} height={720}
                unoptimized loading="eager" className="size-full min-h-0 min-w-0 object-cover first:row-span-2" />
            ))}
          </figure>
        </main>
      </div>
      <Faq />
      <Footer base={SITE_URL} flush />
    </div>
  );
}
