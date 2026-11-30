// 검색·공유 노출 기준값. 서비스(app)는 app.clicktoon.site에서 운영한다.
// TODO(seo): 대표 주소 clicktoon.site에 랜딩 페이지를 올리면 BRAND_URL을 실제 사용하고
// Organization 구조화 데이터의 url을 대표 주소로 옮긴다 (docs/rebuild/todo-2026-11-23.md).
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://app.clicktoon.site").replace(/\/+$/, "");
export const BRAND_URL = "https://clicktoon.site";
export const SITE_NAME = "클릭툰";
export const SITE_TITLE = "클릭툰 - 내 캐릭터로 원하는 자세 그대로, AI 웹툰 장면 생성";
export const SITE_DESCRIPTION =
  "클릭툰은 그림을 못 그려도 3D 마네킹으로 자세를 잡거나 사진에서 구도를 가져와, 내 캐릭터가 그 자세를 취한 한 장면을 AI로 그려 주는 웹툰·캐릭터 작화 도구입니다. 가입하면 무료로 10회 생성할 수 있고, 쓴 횟수는 24시간 뒤 1개씩 다시 채워집니다.";
export const SITE_KEYWORDS = [
  "클릭툰", "AI 웹툰", "웹툰 생성", "캐릭터 포즈", "포즈 생성기", "AI 그림", "캐릭터 일관성",
  "3D 마네킹", "구도 참고", "웹툰 작화", "콘티", "AI 캐릭터 이미지",
];

/** Public pages search engines should index. Private and account pages are noindex. */
/**
 * `lastModified` is the date the page's content last really changed (YYYY-MM-DD).
 * Bump it when you change that page's copy, prices or policy text — not on every deploy,
 * or search engines learn to ignore it.
 */
export const PUBLIC_PAGES = [
  { path: "/", changeFrequency: "weekly", priority: 1, lastModified: "2026-11-30" },
  { path: "/workshop", changeFrequency: "weekly", priority: 0.9, lastModified: "2026-11-30" },
  { path: "/pricing", changeFrequency: "monthly", priority: 0.7, lastModified: "2026-11-28" },
  { path: "/policy/terms", changeFrequency: "yearly", priority: 0.2, lastModified: "2026-11-28" },
  { path: "/policy/refund", changeFrequency: "yearly", priority: 0.2, lastModified: "2026-11-28" },
  { path: "/policy/photo", changeFrequency: "yearly", priority: 0.2, lastModified: "2026-11-28" },
  { path: "/policy/privacy", changeFrequency: "yearly", priority: 0.3, lastModified: "2026-11-28" },
  { path: "/policy/cookies", changeFrequency: "yearly", priority: 0.1, lastModified: "2026-11-28" },
] as const;

/**
 * Paths crawlers should not fetch at all. Account and internal pages are left crawlable
 * on purpose: they carry `noindex`, which crawlers only see when they may fetch the page.
 */
export const PRIVATE_PATHS = ["/api/", "/auth/", "/admin"];

/** Serialize structured data for a <script type="application/ld+json"> tag without breaking out of it. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/**
 * A page's Open Graph block. A page that sets `openGraph` replaces the root one,
 * including the image from app/opengraph-image.png, so the image is repeated here.
 */
export function pageOpenGraph(path: string, title: string, description: string) {
  return {
    type: "website" as const,
    siteName: SITE_NAME,
    locale: "ko_KR",
    url: path,
    title,
    description,
    images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: `${SITE_NAME} - 3D로 자세를 잡고 내 캐릭터로 그리는 AI 웹툰 장면 생성` }],
  };
}
