# app/ — 라우트 트리(페이지 + API)

루트: [../AGENTS.md](../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

Next.js App Router. 화면 조각은 `components/`, 계산·외부 연동은 `lib/`에 두고 여기서는 조립만 한다.

## 하위 문서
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
| `sitemap.ts`, `robots.ts`, 아이콘·OG 이미지 | SEO |
| `llms.txt/route.ts` | AI 검색용 서비스 요약. 가격과 무료 횟수는 DB에서 읽는다 |

## 규칙
- 로그인 보호는 루트 `proxy.ts`(Next 16의 middleware). 공개 경로 `PUBLIC_PREFIXES`(`lib/supabase/public-paths.ts`): `/`, `/login`, `/signup`, `/auth`, `/workshop`, `/characters`, `/policy`, `/pricing`, `/studio/new-rig`, `/feed`, `/creators`. `/charge`는 이 경로만 예외로 공개하며 `/pricing`으로 이동한다. `/charge/success`와 `/charge/fail`은 로그인이 필요하다. API는 matcher에서 빠져 있어 각 라우트가 스스로 인증한다.
- 운영에서 `?poseDebug`는 404.
- 비로그인 중 만든 캐릭터·생성 대기는 로그인 직후 `lib/local/`이 이어받는다. 인증 흐름을 바꾸면 `lib/local/AGENTS.md` 확인.

## 같이 바꿀 것
- 공개 페이지 추가: `lib/supabase/public-paths.ts`의 `PUBLIC_PREFIXES`, `sitemap.ts`.
