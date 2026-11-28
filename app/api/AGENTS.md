# app/api/ — 서버 API (Route Handler)

상위: [../AGENTS.md](../AGENTS.md) · 루트: [../../AGENTS.md](../../AGENTS.md)

서비스의 유일한 백엔드 계층이자 DB에 쓰는 유일한 곳이다. 돈·크레딧·권한 판단은 DB RPC에 맡기고, 라우트는 인증 → 입력 검증 → RPC/스토리지 호출 → 응답만 한다.

## 다음 판단 (도메인 규칙은 lib 문서에)

| 라우트 | 하는 일 | 도메인 문서 |
| --- | --- | --- |
| `generate/` | 포즈 이미지 생성 요청 → `enqueue_metered_generation` | `lib/generation/AGENTS.md` |
| `characters/from-concept/`, `characters/[id]/adopt-concept/` | AI 컨셉아트 생성·채택 | `lib/generation/AGENTS.md` |
| `generations/` (`[id]`, `retry`, `visibility`, `like`) | 생성 기록 조회, 품질 재시도, 공개 전환, 좋아요 | `lib/generation/AGENTS.md` |
| `jobs/run`, `jobs/reap` | QStash가 호출: 생성 실행 / 멈춘 작업 실패 처리 | `lib/generation/AGENTS.md` |
| `reference-pose/` (+ `observation.ts`, `few-shot.ts`) | 사진 → 포즈 추정, 사용량 기록 | `lib/pose/AGENTS.md` |
| `payments/payapp/` (`orders`, `orders/[orderId]`, `feedback`, `return`) | PayApp 주문·상태 조회·서버 통보·팝업 복귀 | `lib/payments/AGENTS.md` |
| `payments/history`, `admin/payments/[orderId]/refund` | 결제 내역, 관리자 환불 | `lib/payments/AGENTS.md` |
| `payments/confirm`, `payments/orders`, `payments/inicis/*` | **레거시**(Toss·이니시스 심사). 확장하지 않는다 | — |
| `quota/`, `wallet/`, `wallet/ledger`, `usage/history`, `hourly-usage/` | 잔액·크레딧 내역·사용 내역·시간당 사용량 | `lib/payments/AGENTS.md` |
| `characters/`, `characters/[id]` | 캐릭터 등록·수정·삭제(`soft_delete_character`) | `types/AGENTS.md` |
| `saved-poses/` (`import`, `[id]`, `public`, `like`) | 자세 저장·가져오기·공개·좋아요 | `lib/pose/AGENTS.md` |
| `feed/`, `feed/[id]`, `compositions/*`, `collections/` | 공개 피드, 인기 포즈, 모음 | `lib/` (feed, server) |
| `account/delete` | 회원 탈퇴 | `supabase/AGENTS.md`(0008) |
| `admin/demo` | 시연 모드 쿠키 토글(관리자) | `lib/AGENTS.md`(demo) |
| `geo/` | 국외 접속 판단(쿠키 동의 배너) | `lib/AGENTS.md`(analytics) |
| `dev/ultimate-rig` | 개발 전용 | — |

## 라우트 작성 규칙

1. 사용자 API는 맨 위에서 `getSessionUser()`(`lib/supabase/session.ts`)로 인증. 없으면 401.
2. 관리자 API는 `isAdmin(user)`(`lib/auth/admin.ts`, `app_metadata.role === "clicktoon_admin"`) 확인. 아니면 403.
3. 서버 간 호출은 서명 검증: QStash는 `verifyQstashRequest`, PayApp은 `verifyFeedback`. 검증 전에는 아무것도 쓰지 않는다.
4. 입력은 zod로 파싱. 클라이언트가 보낸 금액·크레딧·플랜·소유자 ID는 쓰지 않고 서버에서 다시 구한다.
5. DB 접근은 `serverSupabase()`(service role). 다른 사람 데이터가 섞이지 않게 `owner = user.id` 조건을 직접 건다.
6. 실패는 안정적인 코드(`INSUFFICIENT_CREDITS`, `GENERATION_IN_PROGRESS` 등)로 응답하고, 화면에서 `lib/ui/friendly-error.ts`가 문구로 바꾼다. 새 코드를 만들면 friendly-error에도 추가한다.
7. 응답 후 해도 되는 일(분석 이벤트 등)은 `after()`로 미룬다.
8. 캐시되면 안 되는 라우트는 `export const dynamic = "force-dynamic"`.

## 같이 바꿀 것

- 응답 형태를 바꾸면 그 API를 부르는 `lib/data/queries.ts`·컴포넌트와 `scripts/test-*` 테스트.
- RPC 시그니처가 바뀌면 `supabase/bootstrap`의 새 마이그레이션이 먼저다.
