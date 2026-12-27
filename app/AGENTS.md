# app/ — 라우트 트리(페이지 + API)

루트: [../AGENTS.md](../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

Next.js App Router. 화면 조각은 `components/`, 계산·외부 연동은 `lib/`에 두고 여기서는 조립만 한다.

## 하위 문서
- [landing/AGENTS.md](./landing/AGENTS.md) — www 전용 빌드 시점 정적 페이지
- [(app)/AGENTS.md](<./(app)/AGENTS.md>) — 서비스 화면
- [api/AGENTS.md](./api/AGENTS.md) — 서버 API

## 이 문서가 직접 담당하는 곳
| 경로 | 하는 일 |
| --- | --- |
| `login/`, `signup/` | 이메일·OAuth 로그인/가입. 돌아갈 곳은 `?next=`(`/`로 시작하고 `//`가 아닌 경로만) |
| `auth/callback/` | OAuth 콜백 → 세션 쿠키 |
| `auth/consent/` | 필수 동의가 없는 사용자를 `proxy.ts`가 보내는 곳(`lib/legal/agreements.ts`) |
| `characters/pose-inspector/`, `characters/rig-lab/` | 개발용 리그 점검 화면. 메뉴에 노출하지 않는다 |
| `layout.tsx` | 루트: 메타데이터(`lib/seo/site.ts`), 글꼴, Analytics, 쿠키 동의, Toaster |
| `not-found.tsx` | 두 호스트의 404 화면. noindex는 Next가 404 응답에 직접 넣는다 |
| `sitemap.ts`, `robots.ts`, 아이콘·OG 이미지 | SEO |
| `llms.txt/route.ts` | AI 검색용 서비스 요약. 가격과 무료 횟수는 DB에서 읽는다 |

## 규칙
- `www.clicktoon.site`는 세션 확인 전에 루트를 `/landing`으로 내부 재작성한다. 검색 파일은 `lib/seo/landing.ts`가 제공한다. `llms.txt`는 앱과 공유한다.
- 앱의 로그인 보호는 루트 `proxy.ts`(Next 16의 middleware). 공개 경로 `PUBLIC_PREFIXES`(`lib/supabase/public-paths.ts`): `/`, `/login`, `/signup`, `/auth`, `/workshop`, `/characters`, `/policy`, `/pricing`, `/studio/new-rig`, `/feed`, `/creators`. 보호 화면은 `PROTECTED_PAGES`에 등록한다. 두 운영 호스트에서 API·정적 파일도 HTTP → HTTPS 308 전환을 거친다. API는 세션 검사에서 제외하며 각 라우트가 스스로 인증한다.
- 운영에서 `?poseDebug`는 404.
- 비로그인 중 만든 캐릭터·생성 대기는 로그인 직후 `lib/local/`이 이어받는다. 인증 흐름을 바꾸면 `lib/local/AGENTS.md` 확인.
- robots 메타는 페이지마다 하나만 나가게 한다. 루트는 `max-image-preview:large`만 두고(색인 허용이 기본값), 숨길 화면만 layout에서 `robots`를 지정한다.

## 같이 바꿀 것
- 공개 페이지 추가: `lib/supabase/public-paths.ts`의 `PUBLIC_PREFIXES`, `sitemap.ts`.
