# 상세 작업 기록

## 우선순위

적은 날: 2026-11-30

검색 영역 안에서 먼저 할 일이다. 전체 순서는 [전체 TODO](../../todo.md)를 따른다. 2026-11-30 SEO·AEO 점검에서 올림. 이 둘이 없으면 색인 상태를 볼 수 없고, 대표 주소가 열리지 않는다.

- [ ] **검색엔진 등록:** Google Search Console·네이버 서치어드바이저에 `app.clicktoon.site` 등록 → 인증값을 `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`·`NEXT_PUBLIC_NAVER_SITE_VERIFICATION`에 넣고 재빌드·배포(코드는 `app/layout.tsx`에 준비됨) → sitemap 제출. 인증값 발급은 사용자가 한다
- [ ] **브랜드 도메인 랜딩:** `clicktoon.site` 랜딩 페이지(서비스 소개·사용 예시·요금·FAQ, CTA는 `app.clicktoon.site`). 지금은 DNS 레코드가 없어 열리지 않는다. 열린 뒤 같은 문서의 SEO·AEO 항목(www 301, `BRAND_URL`, Organization `sameAs`)을 이어서 한다

## SEO·AEO

적은 날: 2026-11-25

대표 주소는 `clicktoon.site`로 정했다. 서비스(app)는 `app.clicktoon.site`에 둔다. 앱 쪽 기본 설정(메타·sitemap·robots·OG·JSON-LD·FAQ·`llms.txt`)은 적용했다. 우선 처리할 두 가지(검색엔진 등록, 브랜드 랜딩)는 맨 위 "우선순위"로 올렸다.

- [ ] `www.clicktoon.site` → `clicktoon.site` 301 리다이렉트
- [ ] 랜딩 오픈 후 `lib/seo/site.ts`의 `BRAND_URL`을 Organization 구조화 데이터 `url`에 쓰고, 랜딩에 Organization·WebSite JSON-LD와 sitemap 추가
- [ ] 옛 Vercel 배포 `clicktoon.vercel.app`: PG 심사용 유지가 끝나면 내리거나 301, 유지하는 동안은 `noindex` 검토 (레거시 수정은 별도 승인)
- [ ] 공식 SNS·채널이 생기면 Organization `sameAs`에 추가
