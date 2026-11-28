<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# 클릭툰(clicktoon) 리빌드 — 에이전트 진입점

3D 마네킹으로 포즈를 잡고, 등록한 캐릭터를 그 포즈로 AI가 그려 주는 웹툰 작가용 서비스다.
운영 `https://app.clicktoon.site` (Cloudflare Worker `clicktoon-rebuild`), 로컬 `npm run dev` → `localhost:1059`.

## 읽는 방법 (계층형 스펙)

이 파일은 **라우터**다. 요청을 받으면:

1. 아래 0장 규칙을 지킨다(모든 하위 문서보다 우선).
2. 2장 표에서 요청이 어느 폴더의 일인지 고르고, 그 폴더의 `AGENTS.md`를 읽는다.
3. 폴더 문서에도 "다음 판단" 표가 있으면, 더 깊은 폴더의 `AGENTS.md`를 이어서 읽는다.
4. 여러 영역에 걸친 일이면(예: 가격 변경 = DB + 서버 + 화면 + 약관) 해당 문서를 모두 읽고, 각 문서의 "같이 바꿀 것"을 합쳐 작업 목록을 만든다.
5. UI를 만들거나 바꾸면 [DESIGN.md](./DESIGN.md)를 따른다.

문서와 코드가 다르면 **코드가 기준**이다. 다른 점을 발견하면 해당 폴더의 `AGENTS.md`를 함께 고친다. 새 폴더를 만들거나 폴더의 책임이 바뀌면 그 폴더의 `AGENTS.md`와 이 표를 갱신한다.

## 0. 반드시 지킬 것

1. **서버가 판단한다.** 크레딧 차감, 이용권, 결제 완료, 권한, 생성 가능 여부는 DB 함수(RPC)와 Route Handler에서만 결정한다. 클라이언트가 보낸 가격·잔액·플랜·사용자 ID를 믿지 않는다.
2. **DB 쓰기는 서버만.** 브라우저는 Supabase에 직접 쓰지 않는다.
3. **비밀값을 출력하지 않는다.** `.env*`, Wrangler secret, 키, 토큰 값을 채팅·로그·커밋·문서에 쓰지 않는다. 키는 사용자가 env 파일에 직접 넣는다. 이름만 언급한다.
4. **개인정보**(사용자 이메일 등)를 레포나 외부 요청에 넣지 않는다. 테스터 목록은 env/secret으로만.
5. **밖으로 나가는 작업은 먼저 묻는다.** 운영 DB 적용, 배포, Worker secret 변경, 외부 발송, 결제·환불 실행, 파일 다운로드.
6. **커밋·푸시는 요청받았을 때만.** 작업은 브랜치에서 하고, 끝나면 `main`에 병합 → 브랜치(로컬·원격) 삭제. 저장소에는 `main`만 남긴다.
7. 사용자를 대신해 연령·약관 동의 체크를 하지 않는다.
8. 형제 폴더 `../pose-toon`(레거시 서비스)은 건드리지 않는다. 상위 `CLAUDE.md`의 Trigger.dev 안내는 이 레포에 해당하지 않는다(QStash 사용).

## 1. 스택

Next.js 16.4.5 App Router(변경판) · React 19 · TypeScript · Tailwind v4 / OpenNext on Cloudflare Workers / Supabase(Postgres·RLS·Auth·Storage) / Upstash QStash / OpenAI `gpt-image-2` · Google GenAI / three · @react-three/fiber · MediaPipe / PayApp / Mixpanel / TanStack Query · zod · sonner.

## 2. 요청 → 어디로 갈까

| 요청의 성격 | 먼저 읽을 문서 |
| --- | --- |
| 화면(페이지) 추가·수정, 라우팅, 로그인 보호 | [app/AGENTS.md](./app/AGENTS.md) |
| 서버 API, 권한, 입력 검증 | [app/AGENTS.md](./app/AGENTS.md) → `app/api/AGENTS.md` |
| 버튼·카드·패널 등 UI 컴포넌트, 디자인 | [components/AGENTS.md](./components/AGENTS.md) + [DESIGN.md](./DESIGN.md) |
| 3D 편집기, 작업실(포즈·캐릭터·생성 설정 탭) | [components/AGENTS.md](./components/AGENTS.md) → `components/pose-editor/AGENTS.md` |
| AI 생성 품질·프롬프트·모델·작업 큐 | [lib/AGENTS.md](./lib/AGENTS.md) → `lib/generation/AGENTS.md` |
| 결제, 요금제, 크레딧, 무료 생성, 환불 금액 | [lib/AGENTS.md](./lib/AGENTS.md) → `lib/payments/AGENTS.md` |
| 리그·포즈 계산, 사진→포즈, 그림 스타일 | [lib/AGENTS.md](./lib/AGENTS.md) → `lib/pose/AGENTS.md` |
| 약관·개인정보·환불 정책 문구, 사업자 정보 | [lib/AGENTS.md](./lib/AGENTS.md) → `lib/legal/AGENTS.md` |
| 저장 데이터 형식(장면, 캐릭터) | [types/AGENTS.md](./types/AGENTS.md) |
| DB 테이블·RPC·RLS 변경 | [supabase/AGENTS.md](./supabase/AGENTS.md) |
| 테스트, 운영 스크립트, 배포 | [scripts/AGENTS.md](./scripts/AGENTS.md) |
| 정적 이미지·3D 모델·스타일 예시 그림 | [public/AGENTS.md](./public/AGENTS.md) |
| 기획 요청서 확인, 결정 기록, TODO | [docs/AGENTS.md](./docs/AGENTS.md) |

루트 파일: `proxy.ts`(Next 16의 middleware — 세션 갱신·보호 경로, 자세히는 `app/AGENTS.md`), `wrangler.jsonc`(Worker 설정, 공개 vars만), `open-next.config.ts`, `next.config.ts`. `design-lab/`·`artifacts/`는 시안·실험 산출물로 앱 코드에서 import하지 않는다.

## 3. 공통 작업 절차

1. `git switch -c <type>/<name>` — main에서 직접 작업하지 않는다.
2. 2장에서 고른 폴더 문서를 읽는다. Next API는 `node_modules/next/dist/docs/`에서 확인.
3. 구현 → `npx tsc --noEmit` → `npm run lint` → `npm test` 모두 통과.
4. UI 변경은 `npm run dev`로 PC 폭과 390px 폭에서 확인.
5. 커밋 메시지는 영어 명령형. 요청받으면 main 병합·푸시 후 브랜치 삭제.
6. 배포는 요청받았을 때만, 절차는 `scripts/AGENTS.md`.
7. 결정·현황이 바뀌면 `docs/rebuild/todo-2026-11-23.md`와 관련 문서를 갱신한다.
