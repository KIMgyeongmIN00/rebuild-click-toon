루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# app/api/ — 서버 API (Route Handler)

서비스의 유일한 백엔드이자 DB에 쓰는 유일한 곳. 라우트는 인증 → 입력 검증 → RPC/스토리지 호출 → 응답만 한다.

## 하위 문서
- [private-images/AGENTS.md](./private-images/AGENTS.md) — 매핑된 비공개 이미지의 본인 인증과 스트리밍
- [generate/AGENTS.md](./generate/AGENTS.md) — 생성 요청(포즈·컨셉아트 공통 규칙)
- [jobs/AGENTS.md](./jobs/AGENTS.md) — QStash 작업 실행·회수
- [payments/AGENTS.md](./payments/AGENTS.md) — 결제
- [reference-pose/AGENTS.md](./reference-pose/AGENTS.md) — 사진 → 포즈

## 이 문서가 직접 담당하는 라우트
| 라우트 | 하는 일 |
| --- | --- |
| `characters/`, `characters/[id]`, `characters/[id]/adopt-concept`, `characters/from-concept`, `characters/[id]/views` | 캐릭터 CRUD(`soft_delete_character`), 캐릭터 그림 채택·생성(`mode`: create·views, 생성 규칙은 `generate/AGENTS.md`), 확인한 옆·뒤 그림 붙이기 |
| `characters/[id]/sharing`, `characters/[id]/save` | 공유 켜기·끄기(`PUT`, 켤 때 `rights: true` 필수, 만든 회원만), 남의 공유 캐릭터 담기·빼기(`POST`·`DELETE`). `GET characters`는 내 것 뒤에 담은 것을, `GET characters/[id]`는 공유 중이면 남의 것도 `shared`를 붙여 돌려준다 |
| `generations/` (`[id]`, `retry`, `visibility`, `title`, `like`, `thumb`, `scene`, `feedback`) | 생성 기록(목록은 24개씩 `?before=`, `thumb_url`+`result_url`), 작업실에서 이어하기용 장면 읽기(`GET [id]/scene`, 본인·완료 기록만, 읽기 전용, 남의 기록은 404), 품질 재시도(`enqueue_quality_retry`), 공개 전환, 내 작품 제목(`PATCH [id]/title`, 본인·완료 기록만, 빈 값은 삭제. `title`은 본인 응답과, 공개 결과에 한해 피드·상세·인기 응답의 `title`로 나간다. 비공개 결과의 제목은 공개 응답에 넣지 않는다), 좋아요, 목록 썸네일 저장(`PUT [id]/thumb`, 브라우저가 만든 WebP), 결과 평가(`GET`/`PUT [id]/feedback`, 본인의 완료된 포즈 결과만, 컨셉·시연은 `available: false`, 남의 기록은 404. 바디는 `rating`만 받고 검색 사용 여부는 서버 기록 — `lib/server/result-feedback.ts`, 0021) |
| `quota/`, `wallet/`, `wallet/ledger`, `usage/history`, `hourly-usage/` | 잔액·크레딧 내역·사용 내역·시간당 사용량(`credit_status`, `hourly_usage_status`) |
| `survey/` | 서비스 만족도 조사(0035). `POST` 지금 물어볼지(판단은 DB), `PUT` 응답 저장, `DELETE` 나중에. 만든 그림 수와 가입 일수는 DB가 센다 |
| `drawing-styles/` | 내 그림체(0036). `GET` 목록(적용 전 `available: false`), `POST` 만들기. `[id]` `PATCH` 이름·그림 변경, `DELETE`. 그림 파일 정리는 DB 트리거가 기존 파일 정리 대기열에 넣는다 |
| `policy/` | 비회원 화면의 무료 생성 횟수·회복 시간(`public_service_policy`, 0031). 표시용이다 |
| `saved-poses/` (`import`, `[id]`, `public`, `like`) | 자세 저장·가져오기·공개·좋아요(입력 검증 `lib/server/saved-poses.ts`) |
| `feed/`, `feed/[id]`, `compositions/*`, `collections/` | 공개 피드(`feed_items_v2`, `?sort=latest\|popular&period=week\|month\|all&genre=`, 한 페이지 20개: 최신은 `before` 시간 커서, 인기는 `offset`, 최대 200개 — `lib/feed/pagination.ts`. 0034 전에는 `feed_items`로 답하고 `filters: false`; DB 오류는 502), 인기 포즈(좋아요 순 `popular_by_likes`, 0011. 2026-12-26부터 부르는 화면이 없고 추후 사용을 위해 유지), 모음 |
| `public-images/[kind]/[id]` | 공개 그림(`saved/<자세 id>` 썸네일, `result/<생성 id>`, `avatar/<공개 id>-<사진 버전>`, 공유 중인 캐릭터 `character/<캐릭터 id>-<그림 버전>`). 매 요청마다 현재 공개 여부를 먼저 확인한다. 다른 작품을 연결한 자세는 작품 소유자도 일치해야 한다. Worker 내부에 R2 200 사본만 3,600초 보관한다. 브라우저 200·304는 `private, max-age=300, must-revalidate`, 404는 `private, no-store`. 이유·승인 항목은 `docs/rebuild/features/feed/2026-12-06-public-image-cdn-cache.md`. 비공개·삭제·미완료·모르는 id는 404. 서명 URL로 리다이렉트하지 않는다(경로 노출) |
| `private-images/[id]` | 인증된 본인만 매핑 UUID로 캐릭터 참조·저장 자세 썸네일·생성 결과를 조회. 0016 `private_image_source`에서 현재 소유권과 파일 연결을 검증한 뒤 스트리밍(`private, no-store`) |
| `creators/[id]` | 작가 공개 프로필 + 공개 작품 24개씩(`creator_works_page_v2`, `?before=`에 시각과 작품 ID를 함께 전달). 응답은 `PublicAuthor`·`CreatorWork` 키만(`scripts/test-creator-profile.cjs`) |
| `profile/`, `profile/avatar` | 내 닉네임 조회·변경(`PATCH`, 중복은 `NICKNAME_TAKEN`), 프로필 사진 올리기·지우기(`PUT`/`DELETE`, 논리 경로 `avatars/<public_id>/`를 유지하고 R2에 저장. 실제 교체한 객체만 DB 경로 비교 뒤 삭제) |
| `account/delete` | 회원 탈퇴 RPC(0015, 0026에서 갱신). 내부 기록 보관과 파일 삭제 큐 기록을 한 트랜잭션에서 처리한다 |
| `admin/demo`, `admin/payments/[orderId]/refund`, `admin/policy` | 시연 모드 토글, 관리자 환불, 운영 정책 값 변경(`change_service_policy`), 저장된 모든 이미지의 목록과 원본(`admin/images`, `admin/images/[id]`). 시연 토글을 뺀 나머지는 `isAdmin` 필수 |
| `geo/` | 국외 접속 판단(쿠키 동의 배너) |
| `dev/ultimate-rig` | 개발 전용 |

캐릭터 직접 등록(`POST characters`)은 저장 전에 `reserve_character_registration`으로 하루 횟수를 쓰고 실패하면 돌려준다(429 `DAILY_CHARACTER_LIMIT`). 예시 캐릭터 파일은 세지 않는다.

## 규칙
1. 사용자 API는 맨 위에서 `getSessionUser()`(`lib/supabase/session.ts`). 없으면 401. 새로 만드는 `POST`는 이어서 `hasRequiredAgreements`를 확인한다(403 `AGREEMENTS_REQUIRED`, `scripts/test-sprint-privacy-auth.cjs`). 새 회원 경로는 `scripts/sprint-privacy-routes.json`에 분류하고 `scripts/test-sprint-privacy-ownership.cjs`에 본인·타인 검사를 더한다.
2. 관리자 환불은 `isAdmin(user)`가 아니면 404. 시연 토글은 전용 비밀값이 없거나 다르면 404.
3. 서버 간 호출은 서명 검증 전에 아무것도 쓰지 않는다.
4. 입력은 zod로 파싱. 클라이언트가 보낸 금액·크레딧·플랜·소유자 ID는 쓰지 않고 서버에서 다시 구한다.
5. DB는 `serverSupabase()`(service role). `owner = user.id` 조건을 직접 건다.
6. 실패는 안정적인 코드(`INSUFFICIENT_CREDITS`, `GENERATION_IN_PROGRESS` 등)로 응답. 새 코드는 `lib/ui/friendly-error.ts`에 문구 추가.
7. 응답 후 해도 되는 일(분석 이벤트)은 `after()`.
8. 캐시되면 안 되는 라우트는 `export const dynamic = "force-dynamic"`.
9. 탈퇴(`account/delete`)는 계정·작품 DB 행 삭제와 파일 큐 기록을 함께 커밋한다. 서명된 `jobs/reap`이 `image_object_map`에서 개별 경로와 회원·캐릭터·프로필 폴더에 해당하는 키를 찾아 R2 객체를 삭제한다([정리 코드](../../lib/server/account-object-cleanup.ts)). 저장소 실패 시 큐를 남겨 재시도한다. 파일을 새 경로 규칙으로 저장하게 되면 파일 큐와 소비자를 함께 바꾼다(`scripts/test-account-delete.cjs`).

## 같이 바꿀 것
- 응답 형태: 호출하는 `lib/data/queries.ts`·컴포넌트, `scripts/test-*`.
- RPC 시그니처: `supabase/bootstrap` 새 마이그레이션이 먼저.

캐릭터 직접 등록과 컨셉아트 등록의 허용 형식(PNG·JPEG·WebP)과 10 MiB 한도는 `lib/storage/character-upload.ts`에서 공유한다.
