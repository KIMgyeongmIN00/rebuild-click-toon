<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# 클릭툰(clicktoon) 리빌드 — 에이전트 작업 스펙

3D 마네킹으로 포즈를 잡고, 등록한 캐릭터를 그 포즈로 AI가 그려 주는 웹툰 작가용 서비스다.
운영 주소 `https://app.clicktoon.site` (Cloudflare Worker `clicktoon-rebuild`). 이 문서는 **에이전트가 코드를 읽고 고치기 전에 알아야 할 규칙의 단일 기준**이다.
UI를 만들거나 고칠 때는 [DESIGN.md](./DESIGN.md)를 먼저 읽는다.

## 0. 반드시 지킬 것

1. **서버가 판단한다.** 크레딧 차감, 이용권, 결제 완료, 권한, 생성 가능 여부는 DB 함수(RPC)와 Route Handler에서만 결정한다. 클라이언트 값(가격, 잔액, 플랜, 사용자 ID)을 믿지 않는다.
2. **DB 쓰기는 서버만.** 브라우저는 Supabase에 직접 쓰지 않는다. 서버는 `serverSupabase()`(service role)로 쓰고, 사용자 확인은 `getSessionUser()`로 한다.
3. **비밀값을 출력하지 않는다.** `.env*`, Wrangler secret, 키, 토큰 값을 채팅·로그·커밋·문서에 쓰지 않는다. 키는 사용자가 env 파일에 직접 넣는다. 이름만 언급한다.
4. **사용자 이메일 등 개인정보**를 레포나 외부 요청에 넣지 않는다(테스터 목록은 env/secret으로만).
5. **밖으로 나가는 작업은 먼저 묻는다.** 운영 DB 적용, 배포, Worker secret 변경, 외부 발송, 결제·환불 실행, 파일 다운로드.
6. **커밋·푸시는 요청받았을 때만.** 작업은 브랜치 → `main` 병합 → 브랜치(로컬·원격) 삭제로 끝낸다. `main`에는 `main`만 남긴다.
7. 사용자를 대신해 연령·약관 동의 체크를 하지 않는다.
8. 형제 폴더 `../pose-toon`(레거시)은 건드리지 않는다.

## 1. 스택

| 영역 | 사용 |
| --- | --- |
| 프레임워크 | Next.js 16.4.5 App Router (변경판, 위 블록 참고), React 19, TypeScript, Tailwind v4 |
| 런타임·배포 | OpenNext on Cloudflare Workers (`wrangler.jsonc`), 정적 파일은 `ASSETS` 바인딩 |
| DB·인증·저장소 | Supabase (Postgres + RLS, Auth, Storage 버킷 `refs` · `renders` · `results` · `pose-thumbs`) |
| 생성 작업 큐 | Upstash QStash → `/api/jobs/run` (Trigger.dev는 삭제됨. 루트 CLAUDE.md의 Trigger.dev 안내는 이 레포에 해당하지 않는다) |
| 이미지 모델 | OpenAI `gpt-image-2` (`images.edit`), Google GenAI 어댑터 |
| 3D | three, @react-three/fiber, drei. 사진→포즈는 MediaPipe + LLM 관찰 |
| 결제 | PayApp(현행). Toss·KG이니시스 코드는 레거시/심사용 — 확장하지 않는다 |
| 분석 | Mixpanel (`lib/analytics`, 국외 접속은 동의 후) |
| 상태 | TanStack Query, zod 스키마, sonner 토스트 |

포트: `npm run dev` → `localhost:1059`.

## 2. 폴더 구조와 책임

```
app/
  (app)/            로그인 여부와 상관없는 서비스 화면 (Nav·Footer·QueryProvider·GenerationProvider 포함)
    page.tsx          홈(피드·인기 포즈·FAQ)
    workshop/         포즈 작업실 — 핵심 화면 (포즈·캐릭터·생성 설정)
    characters/       캐릭터 목록·등록·상세, AI 컨셉아트
    gallery/ me/      내 결과물, 마이페이지(플랜·크레딧·사용·결제 내역·탈퇴)
    pricing/          요금제 + 결제 버튼 (결제 진입점은 여기 하나, /charge는 리다이렉트)
    charge/           success · fail (결제 팝업 복귀 화면)
    feed/[id]/        공개 결과물 공유 링크 (noindex)
    policy/           약관·개인정보·환불·쿠키·사진 — 비로그인 공개 필수
    admin/            관리자 (app_metadata.role = clicktoon_admin)
    studio/new-rig/   신규 리그 실험 작업실 (기존 작업실과 별개)
  api/              Route Handler = 백엔드. 라우트마다 세션·권한을 직접 확인
    generate/         포즈 생성 요청 → enqueue_metered_generation
    characters/from-concept/  AI 컨셉아트 생성
    jobs/run, jobs/reap       QStash 서명 검증 후 생성 실행 / 멈춘 작업 회수
    reference-pose/   사진 → 포즈 추정 (사용량은 reference_pose_usage 기록)
    payments/payapp/  orders(주문 생성) · feedback(PayApp 서버 통보, 완료 처리) · return(팝업 복귀)
    quota, wallet, usage, hourly-usage  잔액·내역·시간당 사용량
    feed, saved-poses, compositions, collections  공개 피드·자세 저장·인기 포즈
  login/ signup/ auth/  인증 화면, OAuth 콜백, 동의
components/
  ui/               기본 프리미티브 (button, card, input, label, textarea) — 새 화면은 여기부터 재사용
  pose-editor/      3D 편집기. workshop/ 하위가 작업실 탭·생성 드로어·스타일 선택
  account/ payments/ home/ characters/ legal/  화면 단위 컴포넌트
lib/
  supabase/         server.ts(service role, 버킷 상수, signedUrl) · browser.ts · session.ts(getSessionUser)
  generation/       run.ts(생성 실행) · finalize · characters · figures · usage · estimated-cost
  providers/        모델 어댑터(openai, google) · prompt.ts(프롬프트 조립) · retry
  jobs/             QStash 큐 · 서명 검증
  pose/             리그·포즈 계산, 사진→포즈, paint-styles.ts(그림 스타일), saved-scenes
  payments/         payapp.ts(현행) · monthly-plans · plans · (toss, inicis-review: 레거시)
  quota.ts          CreditStatus 타입, 남은 생성 횟수·라벨 계산(표시용)
  legal/            business.ts(사업자 정보 단일 출처) · agreements
  analytics/ seo/ ui/ local/ feed/ data/ storage/ image/
types/              pose.ts · character.ts — zod 스키마가 저장 형식의 기준
supabase/
  bootstrap/        현행 마이그레이션 체인. 0001(베타 초기화) ~ 000N, 각 파일마다 _verify.sql
  migrations/       초기 체인(0001~0016). 0015·0016은 운영 DB에 적용됨. 새 파일을 추가하지 않는다
  templates/        Supabase 메일 템플릿 (대시보드에 수동 반영)
scripts/            test-*.cjs/.mjs (node --test), 배포 가드, PayApp secret 설정, 데이터셋 도구
public/             styles/(ref·thumb·bg 예시 그림), examples/, llms.txt
docs/rebuild/       설계·결정·현황 문서 (아래 6장 상태표 참고)
docs/request-dev/   기획 요청 원본(PDF 등) — git 제외. 읽기만 한다
design-lab/ artifacts/  시안·실험 산출물 (artifacts는 git 제외). 앱 코드에서 import하지 않는다
proxy.ts            (Next 16의 middleware) 세션 갱신, 보호 페이지 → /login. API는 matcher 제외
```

## 3. 파일별로 다루는 법

| 대상 | 규칙 |
| --- | --- |
| `app/api/**/route.ts` | 맨 위에서 `getSessionUser()`로 인증, 입력은 zod로 검증. 돈·크레딧이 걸린 판단은 RPC 호출로 끝낸다. 에러는 안정적인 코드(예: `INSUFFICIENT_CREDITS`)로 돌려주고, 화면에서 `lib/ui/friendly-error.ts`가 사용자 문구로 바꾼다 |
| `supabase/bootstrap/000N_*.sql` | 새 DB 변경은 다음 번호로 추가. **반드시 `000N_*_verify.sql` 쌍**(`begin … rollback`, 성공 시 `VERIFY_OK`). 함수는 `security definer` + `set search_path`, anon/authenticated에서 revoke. 이미 적용된 파일은 고치지 않고 새 번호로 덮는다 |
| DB 적용 | 마이그레이션 + verify를 한 트랜잭션으로 묶어 롤백 드라이런 → 통과 후 사용자 확인 → 적용. 적용 후 해당 문서 갱신 |
| `lib/quota.ts` | 표시용 계산만. 실제 차감 규칙은 `charge_generation_credit` / `generation_credit_cost` (0010) |
| `lib/pose/paint-styles.ts` | 스타일 추가 시 `STYLE_IDS` + `PAINT_STYLES` + `public/styles/{ref,thumb}/<id>.jpg`. 옛 ID는 지우지 않고 `legacy`로 남기고 `currentStyleOf`에 후계 매핑 |
| `lib/providers/prompt.ts` | 이미지 순서가 `[IMAGE n]` 번호다. 순서를 바꾸면 어댑터·테스트를 같이 바꾼다 |
| `types/*.ts` | 저장된 데이터(생성 기록, 저장 장면)가 이 스키마로 다시 파싱된다. 필드는 optional로 추가하고, 없을 때의 옛 동작을 유지한다 |
| `lib/legal/business.ts` | 사업자 정보는 여기서만 바꾼다. 약관·푸터·환불 정책이 참조 |
| `app/(app)/policy/**` | 법정 고지. 금액·크레딧 규칙을 바꾸면 terms·refund·`public/llms.txt`·FAQ를 함께 고친다 |
| `components/ui/*` | 공통 프리미티브. 바꾸면 전 화면 영향 — DESIGN.md 규칙을 따른다 |
| `scripts/test-*.cjs` | TS를 `typescript.transpileModule`로 require해 테스트. 외부 모듈(`@/lib/...`)은 스텁. 동작을 바꾸면 테스트도 같이 |
| `AGENTS.md` 상단 Next 블록 | `next dev`가 다시 쓴다. 지우지 않는다 |
| `.env*` | git 제외. 값을 읽어 출력하지 않는다. 존재 여부·키 이름만 확인 |

## 4. 작업 절차

1. `git switch -c <type>/<name>` (main에서 직접 작업하지 않는다).
2. 관련 코드와 이 문서의 도메인 스펙(5장)을 읽고, Next 관련은 `node_modules/next/dist/docs/` 확인.
3. 구현 → `npx tsc --noEmit` → `npm run lint` → `npm test` (전부 통과해야 함).
4. UI 변경은 `npm run dev` 후 브라우저로 PC·390px 모바일 확인.
5. 커밋 메시지는 영어 명령형 한 줄 + 필요 시 본문. 요청받으면 main에 병합·푸시하고 브랜치 삭제.
6. 배포(요청 시): **항상 `npm run cf:build` → 로그에 `OpenNext build complete` 확인 → `npm run cf:deploy`**. deploy는 `.open-next`를 재사용하므로 빌드를 건너뛰면 옛 코드가 나간다. 배포 후 주요 경로 200 확인.
7. 결정·현황이 바뀌면 `docs/rebuild/todo-2026-11-23.md`와 해당 문서를 갱신한다.

## 5. 도메인 스펙

### 5.1 생성 파이프라인
1. 클라이언트가 `/api/generate`(포즈) 또는 `/api/characters/from-concept`(컨셉아트)로 요청.
2. 라우트가 `enqueue_metered_generation` RPC 호출 → 동시 생성 1건, 시간당 한도, 크레딧 차감을 DB가 한 번에 판단하고 `generations` 행 + outbox를 만든다.
3. QStash가 `/api/jobs/run`을 호출(서명 검증, 재시도 1회, 시도당 15분) → `runGeneration`(`lib/generation/run.ts`).
4. 레퍼런스 다운로드 → `buildPrompt` → 어댑터 호출. 이미지 배열 순서: 포즈 렌더, 캐릭터들, (있으면) 스타일 예시 그림.
5. 결과를 `results` 버킷에 저장하고 finalize. 실패하면 `credit_refund`로 자동 반환.
6. `/api/jobs/reap`이 멈춘 작업을 실패 처리.
- 원가 기준: gpt-image-2 high 1회 ≈ 143원. 사진→포즈 분석은 토큰을 `reference_pose_usage`에 기록.
- 품질 재시도는 `enqueue_quality_retry` (한도는 `docs/rebuild/generation-limits.md`).

### 5.2 무료 생성 · 크레딧 · 이용권
- **무료 생성**: 사용자에게 "무료 생성 10회"로 보인다. 내부는 free 버킷, 최대 10, 1회 쓰면 그 1회가 24시간 뒤 회복. "크레딧"이라고 부르지 않는다.
- **크레딧**: 유료 이용권에서만 쓰는 재화. 포즈 생성 20, AI 컨셉아트 10. 무료 생성이 남아 있으면 그것부터 쓴다.
- **이용권**: 1개월 이용권(Basic·Pro·Studio), 결제 즉시 크레딧 지급, 자동 갱신 없음, 기간 종료 시 소멸. 이용 중 재결제는 자동 전액 취소.
- 상태 조회는 `credit_status` RPC(`cost`, `conceptCost` 포함). 문구는 `lib/quota.ts`의 `balanceLabel`, `PRICE_NOTE` 재사용.

### 5.3 PayApp 결제
- 진입은 `/pricing`의 `PayAppButton`. 결제창은 **팝업**(iframe 금지 — 네이버페이가 깨진다). 클릭 시 동기로 팝업을 먼저 열고 주문을 만든다. 팝업이 막히면 같은 창으로.
- 주문 파라미터: `redirectpay=1`, `skip_cstpage=y`, `returnurl`/`redirecturl` = `/api/payments/payapp/return?order=…`.
- **완료 판단은 `feedback` 서버 통보만**(`verifyFeedback` 해시 검증 → `complete_payapp_order`). return·success 화면은 표시용이며 버튼 쪽은 주문 상태를 2초마다 폴링.
- 환불 금액은 `payapp_refund_quote`(0007)와 환불 정책 문구가 같아야 한다. 취소는 `cancel_payapp_order`.
- 결제 공개 범위는 `PAYAPP_OPEN`(현재 `all`). 설정은 `docs/rebuild/payapp-setup.md`, `scripts/set-payapp-secrets.sh`.

### 5.4 그림 스타일
- 3단계 선택: 채색 유형(선화·흑백·컬러) → 표현 방식 → 자동 배경 ON/OFF(`pose.background`: `auto` | `white`, 없으면 옛 동작) + 추가 프롬프트.
- `color_basic`은 캐릭터 원래 채색 유지(예시 그림 안 보냄). 나머지는 `public/styles/ref/<id>.jpg`를 STYLE REFERENCE로 보내되 예시 속 인물은 따라 그리지 않게 한다. 예시를 못 불러오면 글 지시만으로 진행.
- 기획 원본: `docs/request-dev/image-style-request`. 품질 기록: `docs/rebuild/ai-test-results/2026-11-28-styles/`.

### 5.5 인증 · 권한
- `proxy.ts`가 공개 경로(`/`, `/workshop`, `/characters`, `/policy`, `/pricing`, `/feed`, 인증 화면)를 제외하고 로그인으로 보낸다. API는 각 라우트가 직접 확인.
- 관리자: `isAdmin(user)` = `app_metadata.role === "clicktoon_admin"`. 부여는 Supabase에서 수동.
- 필수 동의(`lib/legal/agreements`)가 없으면 `/auth/consent`로.

### 5.6 법무 문서
- 사업자 정보는 `lib/legal/business.ts`. 환불 규칙은 DB 함수와 일치. 쿠키 정책 표는 실제 쿠키·저장소가 바뀌면 같이 고친다.
- 문서 변경은 사용자 결정 사항이다. 법적 판단이 필요한 문구는 제안만 하고 확정은 사용자에게.

## 6. 문서 상태표 (`docs/rebuild`)

코드와 이 문서가 우선한다. **과거** 문서는 결정 배경으로만 읽고 지시로 따르지 않는다.

| 상태 | 문서 |
| --- | --- |
| 현행 | `todo-2026-11-23.md`(남은 일), `payapp-setup.md`, `generation-limits.md`, `request-2026-11-26-decisions.md`, `db-design-2026-11-23.md`, `asset-licenses.md`, `cloudflare-deployment-status.md`, `ultimate-rig-*.md`, `pose-dataset-quality-policy.md`, `ai-test-results/` |
| 일부 낡음 | `confirmed-product-decisions.md`(11-05 기획. 이후 요청 문서가 우선), `beta-database-erd.md`(0001 기준, 0006~0010 미반영), `reference-image-pose-design.md`(11-08 초안) |
| 과거 | `README.md`, `representative-planning-questionnaire.md`, `rebuild-execution-plan-2026-11-08.md`, `implementation-status.md`, `feature-and-data-cards.md`, `infrastructure-checklist.md`, `backend-routing.md`, `new-database-preflight.md`, `future-features.md`, `partner-setup-prompt.md` |
| DESIGN.md로 대체 | `design-system-architecture.md`, `design-system-foundation.md`, `color-direction-report.md`, `design-tools-and-agent-skills.md` |
