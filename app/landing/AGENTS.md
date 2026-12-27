[루트 AGENTS.md](../../AGENTS.md)

# www 소개 페이지

`page.tsx`는 빌드 때 생성한다. 도메인 분기는 루트 `proxy.ts`에서 처리하고, 페이지에서는 요청별 쿠키나 헤더를 읽지 않는다. 공개 주소는 `BRAND_URL`, 앱 링크는 `SITE_URL`이다.

첫 화면(헤더와 소개)은 스크롤 없이 한 화면에 들어가고, 그 아래에 `faq.tsx`의 자주 묻는 질문과 푸터(`components/footer.tsx`: 정책 링크는 앱 주소로, 사업자 정보는 `BUSINESS`)가 이어진다. `faq.tsx`의 목록은 화면과 `FAQPage` 구조화 데이터에 함께 쓰인다. 가격·무료 생성 문구는 서비스 규칙과 일치시키고(`app/(app)/policy/AGENTS.md`의 "같이 바꿀 것"), 무료 횟수는 적지 않는다.
