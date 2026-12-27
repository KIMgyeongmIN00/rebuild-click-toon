# 검색·브랜드 도메인

2026-12-24 기준, 기존 Cloudflare Worker에 www 커스텀 도메인을 추가했다. `proxy.ts`가 www 요청을 세션 처리 전에 분기한다. `app/landing/page.tsx`는 공통 레이아웃, 디자인 토큰과 버튼을 사용한다. Next.js가 빌드 시 생성한 HTML은 자바스크립트 없이 읽히고 앱의 공개 구도 피드로 연결된다. 직접 구도를 잡는 작업실은 보조 링크로 둔다. 두 호스트는 canonical, robots.txt, sitemap.xml을 각각 제공하고 `/llms.txt`(`app/llms.txt/route.ts`)와 작화 예시는 공유한다.

## 확인 방법

- `npm run dev` 후 `http://www.localhost:1059/`에서 확인한다. 로컬 Chrome에서 JS를 끄고 390px와 1440px로 확인했다. 예시 이미지는 동일한 로컬 파일을 사용했다.
- `npm run build`에서 `○ /landing`과 `.next/server/app/landing.html`을 확인한다. 로컬 프로덕션 서버에 `Host: www.clicktoon.site`로 요청한 루트 응답과 생성된 HTML이 일치해야 한다.
- 기존 앱 배포 절차로 두 주소를 함께 반영한다. 배포 전 Cloudflare의 루트와 www 레코드 충돌 여부를 확인한다. `http://clicktoon.site`와 `https://clicktoon.site`는 경로와 쿼리를 유지해 `https://www.clicktoon.site`로 한 번에 301 이동한다. 2026-12-28에 운영 연결을 확인했다. 색인 여부는 미확인이다.
- 배포 후 각 호스트의 `/robots.txt`가 같은 호스트의 `/sitemap.xml`을 가리키는지 확인한다. www 사이트맵에는 소개 페이지 하나만 포함한다.

[관련 코드와 적용 규칙](../../../../lib/seo/AGENTS.md) · [전체 문서 색인](../../README.md)

## 설계·이력·검증

- [상세 작업 기록](todo-details.md)
- [전체 우선순위](../../todo.md)

## www 검색 의도와 브랜드 메시지

검색량과 유입 경로별 전환율은 아직 확인하지 않았다. 처음 방문한 작가는 기존 장면을 골라 자신의 캐릭터로 만들어 보고 싶다는 가설을 우선한다.

- 브랜드 검색은 클릭툰, ClickToon을 대상으로 한다.
- 핵심 검색 의도는 내 캐릭터로 AI 웹툰 만들기, 웹툰 구도 참고, 그림 스타일 선택이다. 같은 캐릭터로 그린 컬러·흑백·수채화 세 장을 보여 준다.
- 첫 버튼은 앱의 `/#feed`로 연결한다. 3D 마네킹 포즈 편집은 `/workshop` 보조 링크로 제공한다.
- www는 소개 페이지 한 주소만 색인 대상으로 둔다. 2026-12-27부터 자주 묻는 질문은 앱 홈에서 www 소개 페이지 하단으로 옮겼다(화면과 `FAQPage` 구조화 데이터 모두). 첫 화면은 그대로 한 화면이고 FAQ는 그 아래로 스크롤해 본다. 배포 후 호스트별 색인과 대표 URL을 확인하고 브랜드명 포함 여부와 작업별 검색어로 노출수와 클릭률을 비교한다.

## 2026-12-25 배포 전 점검

- 두 운영 호스트에서 HTTP 요청을 같은 경로와 쿼리의 HTTPS로 308 전환한다. 로컬 개발 호스트는 제외한다. 정적 파일에도 적용하려고 Wrangler의 `run_worker_first`를 켰다. 운영에서는 Worker 요청량 변화를 확인한다.
- 존재하지 않는 화면은 `app/not-found.tsx`와 404, noindex로 응답한다. `/missing-page`는 404 처리를 위해 비워 둔 내부 재작성 경로다. 앱의 보호 경로를 추가하면 `proxy.ts`의 `PROTECTED_PAGES`를 갱신한다.
- 로컬 프로덕션 빌드에서 www 루트 HTML과 빌드 파일이 일치했다. 제목, 설명, H1 한 개, 이미지 대체 문구 세 개, canonical, robots, Open Graph, Twitter 카드, JSON-LD 세 종류를 확인했다. 404에는 별도 제목과 noindex를 지정했다.
- www 사이트맵은 소개 한 페이지, app 사이트맵은 공개 경로 여덟 개를 담는다. 두 호스트의 robots.txt가 각각 자신의 사이트맵을 안내한다. llms.txt는 두 호스트에서 공유한다.
- 답변에 인용할 수 있는 본문은 구도 선택, 스타일 선택, 캐릭터 작화, 직접 편집이다. 요금 세부 조건은 앱 `/pricing`에서, FAQ는 www 하단에서 제공한다. 2026-12-26부터 www 본문에 대상(AI 웹툰 작가), 무료 사용권, 플랜 가격대를 적고 구조화 데이터의 `offers`도 같은 내용(무료 생성 가능, 1개월 이용권 최저~최고가)으로 맞췄다. 무료 횟수는 www에 적지 않는다. 가격대는 `lib/payments/monthly-plans.ts`에서 계산한다.
- 운영 DNS·인증서, 크롤러에 대한 Cloudflare 차단 여부, 검색엔진이 선택한 대표 URL, 실제 색인·AI 인용은 이 로컬 점검으로 확인할 수 없다.

## 2026-12-26 재점검 후 변경

- `/workshop`: 빌드된 HTML에 H1과 소개 한 문단을 넣었다. 편집기는 이전처럼 브라우저에서 불러온다.
- `/pricing`: 플랜과 가격이 모두 HTML에 들어 있다. 2026-12-27 병합에서 정적 생성은 되돌렸다. 가격을 DB에서 읽어 관리자가 바꿀 수 있고, 배포 설정에 재검증 캐시가 없기 때문이다. 버튼 상태만 `GET /api/payments/payapp/status`로 묻는다.
- robots 메타는 페이지마다 하나만 나간다. 일반 페이지는 `max-image-preview:large`, 404는 Next가 넣는 `noindex`, 계정 화면은 각 layout의 `noindex`.
- 호스트 이름 끝에 점이 붙은 요청(`www.clicktoon.site.`)도 같은 호스트로 처리한다.
- 앱 홈 구조화 데이터에서 빈 `sameAs`를 지웠다. www 사이트맵에 `lastmod`를, www `WebSite`에 `@id`를 넣었다.

### 결정

- 루트 도메인의 하위 경로(`clicktoon.site/pricing` 등)는 www로 옮긴 뒤 404가 된다. www와 app은 별개 사이트이고 앱 화면은 `app.clicktoon.site` 주소로만 연다. 바꾸지 않는다.
- HSTS 등 보안 헤더는 코드에 두지 않는다. 사이트 전체에 적용하는 보안 헤더가 코드에 없으므로 Cloudflare 설정에서 관리한다.
- "클릭툰" 검색에서 www와 app 중 어느 쪽이 대표로 뜨는지는 배포 후 본다. 의도는 www가 브랜드 소개, app이 서비스다.

## 정적·동적 렌더링 구분

`npm run build`의 경로 표 기준(2026-12-26). 검색 대상 페이지는 모두 빌드 때 HTML이 만들어진다. 남은 차이는 HTML 안에 본문이 얼마나 들어 있는가다.

| 구분 | 경로 | 자바스크립트 없이 보이는 내용 |
| --- | --- | --- |
| 정적, 본문 있음 | www `/`(소개·FAQ), `/policy/*` | 제목, 본문, 구조화 데이터 |
| 요청마다 생성, 본문 있음 | app `/`의 피드 첫 페이지, `/pricing` | 카드 목록, 플랜과 가격 |
| 정적, 껍데기 | `/workshop` | H1과 소개 한 문단. 편집기 전체는 브라우저에서 뜬다 |
| 요청마다 생성 | `/feed/[id]`, `/creators/[id]` | 본문이 있지만 noindex다 |
| 색인 제외 | `/login`, `/signup`, `/characters`, `/gallery`, `/me`, `/studio`, `/charge`, `/admin` | noindex |

추후 구성 후보(미착수): 홈의 구도 피드 첫 화면을 서버에서 그려 넣기, 공개 작품·작가 노출 정책이 정해지면 그 페이지를 색인 대상으로 전환하기. 검색 등록과 색인 확인을 먼저 한다.

## 배포·외부 서비스 연결 목록

코드로 끝나지 않고 배포나 외부 서비스에서 해야 하는 일이다. 모두 사용자 승인 후 진행한다.

| 순서 | 할 일 | 어디서 | 확인 방법 |
| --- | --- | --- | --- |
| 1 | env가 있는 체크아웃에서 `npm run cf:build` 후 배포 | 메인 체크아웃, [scripts/AGENTS.md](../../../../scripts/AGENTS.md) | 앱 로그인 동작, 빌드 로그의 `OpenNext build complete` |
| 2 | `clicktoon.site`·`www.clicktoon.site` DNS와 인증서 연결(2026-12-26 현재 두 이름 모두 DNS 레코드 없음) | Cloudflare | `curl -sI`로 루트 301, www 200, HTTP 308 |
| 3 | Always Use HTTPS, HSTS 등 보안 설정 | Cloudflare | 응답 헤더의 `strict-transport-security` |
| 4 | 봇 차단 설정이 검색·AI 크롤러를 막지 않는지 확인 | Cloudflare 보안 설정 | Search Console URL 검사, 서버 로그 |
| 5 | Google Search Console에 www·app 등록, 사이트맵 제출 | Search Console | "Google이 선택한 표준 URL", 색인 제외 사유 |
| 6 | 네이버 서치어드바이저에 www·app 등록, 사이트맵 제출 | 서치어드바이저 | 수집 현황 |
| 7 | 인증 메타를 쓰는 경우 `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`·`NEXT_PUBLIC_NAVER_SITE_VERIFICATION`을 빌드 env에 넣기(2026-12-26 현재 운영 HTML에 두 태그 없음) | 빌드하는 PC의 `.env.local` | 운영 HTML의 메타 태그 |
| 8 | Bing Webmaster Tools 등록(ChatGPT·Copilot 검색이 Bing 색인을 쓴다) | Bing Webmaster | 사이트맵 처리 상태 |
| 9 | IndexNow(네이버·Bing에 바뀐 주소 알리기). 키 파일과 제출 호출이 필요해 코드 작업도 따른다. 미구현 | 코드 + 네이버·Bing | 제출 응답 200 |
| 10 | `/pricing`을 실제로 하루마다 다시 만들려면 OpenNext 증분 캐시(R2 또는 KV 바인딩)가 필요하다. 지금 설정(`open-next.config.ts` 기본값)에서는 배포 때 만든 HTML이 다음 배포까지 쓰인다. 가격은 코드와 함께 배포되므로 내용은 어긋나지 않는다 | `open-next.config.ts`, `wrangler.jsonc` | 응답의 `cache-control`, 하루 뒤 재생성 여부 |
| 11 | Rich Results Test로 www·app 홈 구조화 데이터 확인 | Google 도구 | 오류 0건 |
| 12 | Worker 요청량 확인(`run_worker_first`로 정적 파일도 Worker를 거친다) | Cloudflare 대시보드 | 요청 수 추이 |
| 13 | 1~2주 뒤 "클릭툰" 검색의 대표 호스트와 색인 수 확인 | Search Console, 서치어드바이저 | 호스트별 노출·클릭 |
| 14 | 옛 `clicktoon.vercel.app` 정리(noindex 또는 301) | Vercel, 별도 승인 | 검색 결과에서 사라지는지 |
| 15 | 공식 SNS·채널이 생기면 `Organization.sameAs`에 추가 | `app/(app)/page.tsx`, `app/landing/page.tsx` | Rich Results Test |
