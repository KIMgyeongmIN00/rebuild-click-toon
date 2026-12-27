# lib/seo/ — 사이트 메타

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`site.ts` — `SITE_NAME`, `SITE_TITLE`, `SITE_DESCRIPTION`, `SITE_KEYWORDS`, `SITE_URL`, `PUBLIC_PAGES`. 루트 layout·robots·sitemap이 참조하는 단일 출처.

`landing.ts` — `BRAND_URL`의 robots.txt와 sitemap.xml. 소개 문구를 바꾸면 `LANDING_LAST_MODIFIED`를 그날로 올린다. 소개 페이지와 JSON-LD는 `app/landing/page.tsx`가 담당한다. 앱 주소는 `SITE_URL`로 유지한다.

## 규칙
- `PUBLIC_PAGES[].lastModified`는 그 페이지 내용(문구·가격·약관)이 실제로 바뀐 날짜. 그 페이지를 고칠 때만 올리고, 배포마다 바꾸지 않는다.
- 홈 JSON-LD에는 무료 조건만 둔다. 유료 Offer는 결제가 열려 있고 판매 목록이 유효할 때만 /pricing에서 같은 목록으로 만든다.
- 공개되지 않은 `/feed/{id}`는 404(`lib/server/feed.ts`의 `feedSlugExists`).
