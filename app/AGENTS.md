# app/ — 라우트(페이지 + API)

상위: [../AGENTS.md](../AGENTS.md)

Next.js App Router의 라우트 트리. 페이지 화면과 서버 API(Route Handler)가 모두 여기 있다. 화면 조각은 `components/`, 계산·외부 연동은 `lib/`에 두고 여기서는 조립만 한다.

## 다음 판단

| 요청 | 읽을 문서 |
| --- | --- |
| 서버 API 추가·수정, 권한·입력 검증, 결제 통보, 생성 요청 | [api/AGENTS.md](./api/AGENTS.md) |
| 서비스 화면(홈, 작업실, 캐릭터, 갤러리, 마이페이지, 요금제, 정책, 관리자) | [(app)/AGENTS.md](<./(app)/AGENTS.md>) |
| 로그인·가입·OAuth 콜백·필수 동의 | 아래 "인증 화면" |

## 폴더

| 경로 | 하는 일 |
| --- | --- |
| `(app)/` | Nav·Footer·QueryProvider·GenerationProvider가 감싸는 서비스 화면 |
| `api/` | 백엔드. 라우트마다 세션·권한을 직접 확인 |
| `login/`, `signup/` | 이메일·OAuth 로그인/가입 화면 |
| `auth/callback/` | OAuth 콜백 → 세션 쿠키 |
| `auth/consent/` | 필수 동의가 없는 사용자를 `proxy.ts`가 보내는 곳 |
| `characters/pose-inspector/`, `characters/rig-lab/` | 개발용 리그 점검 화면(서비스 메뉴에 노출하지 않음) |
| `layout.tsx` | 루트: 메타데이터·글꼴·Analytics·쿠키 동의·Toaster |
| `sitemap.ts`, `robots.ts`, 아이콘·OG 이미지 | SEO. 공개 페이지를 추가하면 sitemap도 확인 |

## 라우팅·보호 규칙 (`proxy.ts`)

- 공개 경로: `/`, `/login`, `/signup`, `/auth`, `/workshop`, `/characters`, `/policy`, `/pricing`, `/studio/new-rig`, `/feed`. 그 밖은 비로그인 시 `/login`으로.
- `/policy/**`는 법정 고지라 **반드시 비로그인 공개**(PG 심사도 계정 없이 본다).
- API는 matcher에서 제외 — 각 라우트가 스스로 인증한다.
- 운영에서 `?poseDebug`는 404.
- 공개 경로를 바꾸면 `proxy.ts`의 `PUBLIC_PREFIXES`와 이 문서를 같이 고친다.

## 인증 화면

- 로그인 후 돌아갈 곳은 `?next=` 파라미터(같은 사이트 경로만 허용).
- 비로그인으로 만든 캐릭터·생성 대기는 로그인 직후 `lib/local/sync.ts`·`lib/local/pending.ts`가 이어받는다. 인증 흐름을 바꾸면 이 둘을 확인한다.
