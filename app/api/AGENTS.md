# app/api/ — 서버 API (Route Handler)

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

서비스의 유일한 백엔드이자 DB에 쓰는 유일한 곳. 라우트는 인증 → 입력 검증 → RPC/스토리지 호출 → 응답만 한다.

## 하위 문서
- [generate/AGENTS.md](./generate/AGENTS.md) — 생성 요청(포즈·컨셉아트 공통 규칙)
- [jobs/AGENTS.md](./jobs/AGENTS.md) — QStash 작업 실행·회수
- [payments/AGENTS.md](./payments/AGENTS.md) — 결제
- [reference-pose/AGENTS.md](./reference-pose/AGENTS.md) — 사진 → 포즈

## 이 문서가 직접 담당하는 라우트
| 라우트 | 하는 일 |
| --- | --- |
| `characters/`, `characters/[id]`, `characters/[id]/adopt-concept`, `characters/from-concept` | 캐릭터 CRUD(`soft_delete_character`), 컨셉아트 채택·생성(생성 규칙은 `generate/AGENTS.md`) |
| `generations/` (`[id]`, `retry`, `visibility`, `like`, `thumb`, `scene`) | 생성 기록(목록은 24개씩 `?before=`, `thumb_url`+`result_url`), 작업실에서 이어하기용 장면 읽기(`GET [id]/scene`, 본인·완료 기록만, 읽기 전용, 남의 기록은 404), 품질 재시도(`enqueue_quality_retry`), 공개 전환, 좋아요, 목록 썸네일 저장(`PUT [id]/thumb`, 브라우저가 만든 WebP) |
| `quota/`, `wallet/`, `wallet/ledger`, `usage/history`, `hourly-usage/` | 잔액·크레딧 내역·사용 내역·시간당 사용량(`credit_status`, `hourly_usage_status`) |
| `saved-poses/` (`import`, `[id]`, `public`, `like`) | 자세 저장·가져오기·공개·좋아요(입력 검증 `lib/server/saved-poses.ts`) |
| `feed/`, `feed/[id]`, `compositions/*`, `collections/` | 공개 피드(`feed_items`, 한 페이지 24개: 최신은 `before` 시간 커서, 인기·급상승은 `offset`, 최대 60개 — `lib/feed/pagination.ts`; DB 오류는 502), 인기 포즈(좋아요 순 `popular_by_likes`, 0011 전에는 함수가 없으면 `popular_compositions_by_kind`로 대체), 모음 |
| `public-images/[kind]/[id]` | 공개 그림(`saved/<자세 id>` 썸네일, `result/<생성 id>`). 지금 공개인지 확인하고 Storage에서 service role로 받아 그대로 흘려보낸다. `Cache-Control: public, max-age=300, s-maxage=3600, stale-while-revalidate=60`(`lib/feed/public-images.ts`), 200만 `caches.default`(키=경로)에 저장해 적중 시 공개 확인을 건너뛴다(비공개 노출 최대 약 1시간). ETag·304, 404는 `private, no-store`. 이유·승인 항목은 `docs/rebuild/features/feed/2026-12-06-public-image-cdn-cache.md`. 비공개·삭제·미완료·모르는 id는 404. 서명 URL로 리다이렉트하지 않는다(경로 노출) |
| `creators/[id]` | 작가 공개 프로필 + 공개 작품 24개씩(`creator_works`, `?before=`). 응답은 `PublicAuthor`·`CreatorWork` 키만(`scripts/test-creator-profile.cjs`) |
| `profile/`, `profile/avatar` | 내 닉네임 조회·변경(`PATCH`, 중복은 `NICKNAME_TAKEN`), 프로필 사진 올리기·지우기(`PUT`/`DELETE`, 공개 버킷 `avatars/<public_id>/`) |
| `account/delete` | 회원 탈퇴(0008). 프로필 사진 폴더 `avatars/<public_id>/`도 지운다 |
| `admin/demo`, `admin/payments/[orderId]/refund` | 시연 모드 토글, 관리자 환불(`isAdmin` 필수) |
| `geo/` | 국외 접속 판단(쿠키 동의 배너) |
| `dev/ultimate-rig` | 개발 전용 |

## 규칙
1. 사용자 API는 맨 위에서 `getSessionUser()`(`lib/supabase/session.ts`). 없으면 401.
2. 관리자 API는 `isAdmin(user)`. 아니면 403.
3. 서버 간 호출은 서명 검증 전에 아무것도 쓰지 않는다.
4. 입력은 zod로 파싱. 클라이언트가 보낸 금액·크레딧·플랜·소유자 ID는 쓰지 않고 서버에서 다시 구한다.
5. DB는 `serverSupabase()`(service role). `owner = user.id` 조건을 직접 건다.
6. 실패는 안정적인 코드(`INSUFFICIENT_CREDITS`, `GENERATION_IN_PROGRESS` 등)로 응답. 새 코드는 `lib/ui/friendly-error.ts`에 문구 추가.
7. 응답 후 해도 되는 일(분석 이벤트)은 `after()`.
8. 캐시되면 안 되는 라우트는 `export const dynamic = "force-dynamic"`.
9. 탈퇴(`account/delete`)는 약관 제4조대로 결과물까지 지운다. 결과 원본·포즈 렌더는 `<character_id>/` 아래에 있으므로 `generations.result_path`·`render_path`로 지우고, 회원 폴더(`results`·`renders`·`pose-thumbs`)와 캐릭터 참조 폴더도 비운다. 파일 삭제나 목록 조회가 실패하면 계정을 지우지 않는다. 파일을 새 경로 규칙으로 저장하게 되면 여기도 함께 바꾼다(`scripts/test-account-delete.cjs`).

## 같이 바꿀 것
- 응답 형태: 호출하는 `lib/data/queries.ts`·컴포넌트, `scripts/test-*`.
- RPC 시그니처: `supabase/bootstrap` 새 마이그레이션이 먼저.
