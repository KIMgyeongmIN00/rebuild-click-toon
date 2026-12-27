# 상세 작업 기록

## 우선순위

- [x] 앱과 함께 `www.clicktoon.site`를 배포한 뒤 HTTPS, 검색 파일, 앱 이동 링크를 확인했다(2026-12-28).
- [ ] Google Search Console과 네이버 서치어드바이저에서 www와 app의 소유권을 확인하고 호스트별 사이트맵을 제출한다. HTML 인증 시 기존 `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`·`NEXT_PUBLIC_NAVER_SITE_VERIFICATION` 값이 해당 주소에 유효한지 확인한다.

- [ ] [배포·외부 서비스 연결 목록](README.md#배포외부-서비스-연결-목록)을 순서대로 진행한다.

## SEO·AEO

- [x] 2026-12-26 재점검 결과를 반영했다: `/workshop` H1, `/pricing` 정적화(하루 주기), www 본문·구조화 데이터 일치, robots 메타 하나로 정리.
- [ ] 홈 구도 피드 첫 화면의 서버 렌더링 등 [정적·동적 구분](README.md#정적동적-렌더링-구분)의 추후 구성. 검색 등록과 색인 확인 뒤에 정한다.
- [ ] IndexNow 구현(네이버·Bing).
- [ ] `/pricing` 하루 주기 재생성에 필요한 OpenNext 증분 캐시 연결 여부 결정.

- [x] 2026-12-26 루트 도메인의 HTTP·HTTPS 요청을 경로와 쿼리를 유지해 HTTPS www로 한 번에 301 전환하도록 구성했다. 운영 연결은 배포 후 확인한다.
- [ ] 공개 작품 `/feed/[id]`의 외부 검색 노출 범위와 작가 동의, 공개 이미지 검색 허용 여부를 검토한다. 결정 전까지 noindex를 유지한다.
- [ ] 공개 작가 `/creators/[id]`의 프로필 검색 노출 동의와 철회 방식을 작품 정책과 별도로 검토한다. 결정 전까지 noindex를 유지한다.

- [x] 2026-12-25 두 호스트에 HTTP → HTTPS 308과 Next.js 404 안내를 적용하고 로컬 빌드의 메타데이터와 검색 경로를 확인했다.
- [x] 2026-12-24 대표 주소를 www로 결정하고 전용 HTML·robots·sitemap과 Organization·WebSite·SoftwareApplication를 구현했다. 당시 루트 도메인 연결은 보류했다.
- [ ] 소개할 기능이 늘어나면 스크롤 인터랙션을 검토한다.
- [ ] 옛 Vercel 배포 `clicktoon.vercel.app`: PG 심사용 유지가 끝나면 내리거나 301, 유지하는 동안은 `noindex` 검토 (레거시 수정은 별도 승인)
- [ ] 공식 SNS·채널이 생기면 Organization `sameAs`에 추가
