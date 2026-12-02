<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# 클릭툰(clicktoon) 리빌드 — 루트 AGENTS.md

3D 마네킹으로 포즈를 잡고, 등록한 캐릭터를 그 포즈로 AI가 그려 주는 웹툰 작가용 서비스.
운영 `https://app.clicktoon.site` (Cloudflare Worker `clicktoon-rebuild`), 로컬 `npm run dev` → `localhost:1059`.

## 읽는 방법

모든 에이전트는 이 파일에서 시작한다. 이 파일에는 **모든 작업에 공통으로 적용되는 규칙**과 **파일 트리**만 있다. 도메인 규칙은 각 폴더의 `AGENTS.md`에 있다.

1. 아래 "반드시 지킬 것"을 먼저 적용한다.
2. 트리에서 작업할 파일·폴더를 찾는다.
3. **루트에서 그 폴더까지 경로에 있는 `AGENTS.md`를 위에서부터 차례로 모두 읽는다.** 예: `components/pose-editor/workshop/style-picker.tsx`를 고치면 `components/AGENTS.md` → `components/pose-editor/AGENTS.md` → `components/pose-editor/workshop/AGENTS.md`.
4. 각 문서의 "같이 바꿀 것"이 다른 폴더를 가리키면, 그 폴더의 `AGENTS.md`도 같은 방식으로 읽는다.
5. 화면·컴포넌트를 만들거나 바꾸면 [DESIGN.md](./DESIGN.md)를 읽는다.
6. 규칙이 부딪히면 이 파일이 이긴다. 그다음은 더 깊은(구체적인) 폴더 문서.

## 반드시 지킬 것

1. **서버가 판단한다.** 크레딧 차감, 이용권, 결제 완료, 권한, 생성 가능 여부는 DB 함수(RPC)와 Route Handler에서만 결정한다. 클라이언트가 보낸 가격·잔액·플랜·사용자 ID를 믿지 않는다.
2. **DB 쓰기는 서버만.** 브라우저는 Supabase에 직접 쓰지 않는다.
3. **비밀값을 출력하지 않는다.** `.env*`, Wrangler secret, 키, 토큰 값을 채팅·로그·커밋·문서에 쓰지 않는다. 키는 사용자가 env 파일에 직접 넣는다. 이름만 언급한다.
4. **개인정보**(사용자 이메일 등)를 레포나 외부 요청에 넣지 않는다. 테스터 목록은 env/secret으로만.
5. **밖으로 나가는 작업은 먼저 묻는다.** 운영 DB 적용, 배포, Worker secret 변경, 외부 발송, 결제·환불 실행, 유료 AI 호출 테스트, 파일 다운로드.
6. **커밋·푸시는 요청받았을 때만.** 작업은 브랜치에서 하고 끝나면 `main`에 병합 → 브랜치(로컬·원격) 삭제. 저장소에는 `main`만 남긴다.
7. 사용자를 대신해 연령·약관 동의 체크를 하지 않는다.
8. 형제 폴더 `../pose-toon`(레거시 서비스)은 건드리지 않는다. 상위 폴더 `CLAUDE.md`의 Trigger.dev 안내는 이 레포에 해당하지 않는다(QStash 사용).
9. **이미 저장된 데이터가 계속 읽혀야 한다.** 스키마·ID·enum은 추가만 하고, 지우거나 이름을 바꾸지 않는다.
10. **문서와 코드가 다르면 코드가 기준**이다. 다른 점을 찾으면 해당 `AGENTS.md`를 함께 고친다.

## 스택

Next.js 16.4.5 App Router(변경판, 위 블록) · React 19 · TypeScript · Tailwind v4 / OpenNext on Cloudflare Workers / Supabase(Postgres·RLS·Auth·Storage) / Upstash QStash / OpenAI `gpt-image-2` · Google GenAI / three · @react-three/fiber · MediaPipe / PayApp / Mixpanel / TanStack Query · zod · sonner.

## 공통 작업 절차

1. `git switch -c <type>/<name>`.
2. 경로의 `AGENTS.md`를 읽는다. Next API는 `node_modules/next/dist/docs/`에서 확인.
3. 구현 → `npx tsc --noEmit` → `npm run lint` → `npm test` 모두 통과.
4. UI 변경은 `npm run dev`로 PC 폭과 390px 폭에서 확인.
5. 커밋 메시지는 영어 명령형. 요청받으면 main 병합·푸시 후 브랜치 삭제.
6. 배포는 요청받았을 때만 — 절차는 [scripts/AGENTS.md](./scripts/AGENTS.md).
7. 결정·현황이 바뀌면 `docs/rebuild/todo.md`와 관련 문서를 갱신.

## 문서 유지

- 폴더를 새로 만들면 그 폴더에 `AGENTS.md`를 두고(하는 일 · 파일 · 규칙 · 같이 바꿀 것), 아래 트리와 상위 폴더 문서의 "하위 문서"에 추가한다.
- 폴더 문서는 첫 줄에 루트로 가는 링크를 둔다. 공통 규칙은 폴더 문서에 다시 쓰지 않는다.

## 파일 트리

링크가 걸린 항목마다 `AGENTS.md`가 있다. 링크 없는 하위 폴더·파일은 가장 가까운 상위 `AGENTS.md`가 다룬다.

- [DESIGN.md](./DESIGN.md) — 디자인 방향과 UI 규칙(토큰, 컴포넌트, 선택 상태, 캡슐 버튼, 반응형, 문구)
- `proxy.ts` — Next 16의 middleware: 세션 갱신, 보호 경로 → [app/AGENTS.md](./app/AGENTS.md)
- `wrangler.jsonc`, `open-next.config.ts`, `next.config.ts` — Worker·빌드 설정(공개 vars만) → [scripts/AGENTS.md](./scripts/AGENTS.md)
- `design-lab/`, `artifacts/` — 시안·실험 산출물(artifacts는 git 제외). 앱 코드에서 import하지 않는다
- [app/](./app/AGENTS.md) — 라우트(로그인·가입·OAuth·동의·루트 layout·SEO)
  - [(app)/](<./app/(app)/AGENTS.md>) — 서비스 화면(홈·캐릭터·갤러리·마이페이지·피드·실험 작업실)
    - [workshop/](<./app/(app)/workshop/AGENTS.md>) — 포즈 작업실 화면
    - [pricing/](<./app/(app)/pricing/AGENTS.md>) — 요금제·결제 진입점
    - [charge/](<./app/(app)/charge/AGENTS.md>) — 결제 팝업 복귀
    - [policy/](<./app/(app)/policy/AGENTS.md>) — 약관·개인정보·환불·쿠키·사진
    - [admin/](<./app/(app)/admin/AGENTS.md>) — 관리자
  - [api/](./app/api/AGENTS.md) — 서버 API 공통 규칙, 캐릭터·생성 기록·잔액·자세·피드·탈퇴
    - [generate/](./app/api/generate/AGENTS.md) — 포즈·컨셉아트 생성 요청
    - [jobs/](./app/api/jobs/AGENTS.md) — QStash 작업 실행·회수
    - [payments/](./app/api/payments/AGENTS.md) — PayApp 주문·통보·복귀, 레거시 결제
    - [reference-pose/](./app/api/reference-pose/AGENTS.md) — 사진 → 포즈
- [components/](./components/AGENTS.md) — 화면 조각(nav·footer·provider 등)
  - [ui/](./components/ui/AGENTS.md) — 공통 프리미티브
  - [pose-editor/](./components/pose-editor/AGENTS.md) — 3D 편집기, 두 리그
    - [workshop/](./components/pose-editor/workshop/AGENTS.md) — 작업실 탭·생성 드로어·스타일 선택
  - [payments/](./components/payments/AGENTS.md) — PayApp 팝업 결제 버튼
  - [account/](./components/account/AGENTS.md) — 마이페이지 패널
  - [home/](./components/home/AGENTS.md) — 홈·피드·FAQ
  - [characters/](./components/characters/AGENTS.md) — 캐릭터 카드·폼
  - [legal/](./components/legal/AGENTS.md) — 약관 렌더러·동의 체크박스
- [lib/](./lib/AGENTS.md) — 도메인 로직(`quota.ts`, 시연 모드, `utils.ts`)
  - [generation/](./lib/generation/AGENTS.md) — 생성 실행·상태 전이·사용량
  - [providers/](./lib/providers/AGENTS.md) — 모델 어댑터·프롬프트·이미지 순서
  - [jobs/](./lib/jobs/AGENTS.md) — QStash 큐
  - [payments/](./lib/payments/AGENTS.md) — 결제·요금제·크레딧 규칙
  - [pose/](./lib/pose/AGENTS.md) — 리그·사진→포즈·그림 스타일·저장 자세
  - [legal/](./lib/legal/AGENTS.md) — 사업자 정보·동의
  - [supabase/](./lib/supabase/AGENTS.md) — DB 클라이언트·세션
  - [auth/](./lib/auth/AGENTS.md) — 관리자 판단
  - [data/](./lib/data/AGENTS.md) — 화면 공유 쿼리
  - [ui/](./lib/ui/AGENTS.md) — 에러 문구·UI 훅
  - [local/](./lib/local/AGENTS.md) — 비로그인 로컬 저장
  - [feed/](./lib/feed/AGENTS.md) · [server/](./lib/server/AGENTS.md) — 공개 피드 타입 · 서버 읽기·검증
  - [home/](./lib/home/AGENTS.md) · [characters/](./lib/characters/AGENTS.md) — 홈 예시 · 시작용 캐릭터
  - [analytics/](./lib/analytics/AGENTS.md) — Mixpanel
  - [seo/](./lib/seo/AGENTS.md) — 사이트 메타
  - [storage/](./lib/storage/AGENTS.md) · [image/](./lib/image/AGENTS.md) — presigned URL · 썸네일(현재 미사용)
- [types/](./types/AGENTS.md) — 저장 데이터 스키마(장면·캐릭터)
- [supabase/](./supabase/AGENTS.md) — DB
  - [bootstrap/](./supabase/bootstrap/AGENTS.md) — 현행 마이그레이션 체인, 변경 절차
  - [migrations/](./supabase/migrations/AGENTS.md) — 초기 체인(추가 금지)
  - [templates/](./supabase/templates/AGENTS.md) — Auth 메일 템플릿
- [scripts/](./scripts/AGENTS.md) — 테스트, 운영 스크립트, 배포
  - [pose-dataset/](./scripts/pose-dataset/AGENTS.md) — 포즈 데이터셋
- [public/](./public/AGENTS.md) — 정적 파일
  - [styles/](./public/styles/AGENTS.md) — 그림 스타일 예시
  - [models/](./public/models/AGENTS.md) — 3D 모델
- [docs/](./docs/AGENTS.md) — 기획 요청(`request-dev/`, git 제외) 다루는 법
  - [rebuild/](./docs/rebuild/AGENTS.md) — 설계·결정·현황 문서와 상태표, TODO
    - [incidents/](./docs/rebuild/incidents/AGENTS.md) — 장애 기록·런북
