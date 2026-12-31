[루트 AGENTS.md](../../AGENTS.md)

# supabase/bootstrap/ — 현행 마이그레이션 체인

적용됨: 0001 베타 초기화 · 0002 생성 빈도·재시도 · 0003 시간당 예외 · 0004 플랜·일일 무료 · 0005 무료 누적 · 0006 PayApp 주문 · 0007 유료 플랜 규칙·환불 금액 · 0008 회원 탈퇴 · 0009 사진→포즈 사용량 · 0010 크레딧 가격(20/10).

추가 적용됨: 0011 인기 순위를 좋아요 수로(`popular_by_likes` 추가, 공개 저장 자세·공개 결과만, `popular_compositions_by_kind`는 그대로 둠, `migrations/0015`·`0016` 필요). 0012 작가 공개 프로필(`creator_profiles`, `ensure_creator_profiles`, `creator_works`, 공개 버킷 `avatars`, 기존 회원 백필). 0013 이미지 벡터 검색(pgvector·원본 자격 뷰·본인/공용 service-role RPC, 2026-12-07 운영 검증 완료). 0014 작가 작품 커서(`creator_works_page_v2`, 시각과 작품 ID, 기존 RPC 유지, 2026-12-07).

0016 이미지 R2 매핑과 본인 이미지 권한 RPC는 2026-12-07에 운영 적용하고 `VERIFY_OK`를 확인했다.

참고(Supabase 원본 삭제 후): `0012_creator_profiles_verify.sql`은 `storage.buckets`를, 초기 마이그레이션(0001·0002·0015)은 `storage.objects`·`storage.buckets`를 참조한다. 이것들은 Supabase Storage가 있어야 의미가 있는 적용된 기록이므로 고치지 않고, 원본 삭제 뒤에는 새로 실행하지 않는다. 이미지 검증은 R2·`image_object_map` 기준(`scripts/test-image-storage.cjs`, 운영 R2 객체와 매핑 대조)으로 한다. `0016_image_object_map_verify.sql`은 가짜 행으로만 검증하므로 계속 실행할 수 있다.

2026-12-08 운영 적용: 0019 자동 색인 작업(`visual_index_jobs`·일일 사용량, 포즈 완료 트리거, claim·종료·저장·발행·공개 범위 갱신·집계 RPC, service-role 전용). 롤백 드라이런과 적용 후 검증이 `VERIFY_OK`. 앱은 0019가 없어도 동작한다.

2026-12-08 운영 적용: 0020 사진 포즈 예시(`pose_examples`·`pose_example_jobs`·일일 사용량, 포즈 완료 트리거, claim·종료·저장·발행·시드 저장/비활성화·검색 RPC, service-role 전용). 롤백 드라이런과 적용 후 검증이 `VERIFY_OK`. 앱은 0020이 없어도 동작한다.

2026-12-09 운영 적용: 0021 결과 피드백(`result_feedback`, 결과마다 서버가 판정한 검색 사용 여부와 평가. 생성 기록·사진 분석 행 생성·평가·관리자 집계 RPC, service-role 전용, 작품·계정 삭제 시 함께 삭제). 앱은 0021이 없어도 동작하고 피드백 버튼만 숨긴다. 적용 당시 파일에 `begin`/`commit`이 없어 드라이런이 롤백되지 않았다(이후 추가). 드라이런 전에는 마이그레이션과 검증 파일 모두 `begin;`이 있는지 확인한다.

0015는 2026-12-07 운영에 적용했다. 0017 AI 호출 추적 원장(`ai_call_events` 및 service-role 전용 기간·작업·모델별 집계 RPC)과 0018 내 작품 제목(`generations.title`, nullable. 공개 결과의 제목은 공개 화면에도 보인다)은 2026-12-08 운영에 적용했다.

**2026-12-27 운영 적용: 0022 → 0025 → 0023 → 0026 → 0027 → 0028 → 0029 → 0030 → 0031 → 0032.** 운영 사본으로 예행연습한 뒤 적용했고, 적용 직후 검증이 모두 `VERIFY_OK`였다. 0023 검증은 기존 대기열 행이 있으면 `legacy_pending` 건수 비교에서 실패하므로 그 기대값만 현재 건수로 바꿔 돌렸다. 아래의 "로컬에서만 검증"은 적용 전 기록이다.

**2026-12-31 운영 적용: 0033 → 0034 → 0035 → 0036.** 하나씩 롤백 드라이런한 뒤 적용했고 드라이런과 적용 직후 검증이 모두 `VERIFY_OK`였다. 앱 배포보다 먼저 적용했다.

0022 실패 확정·크레딧 반환은 로컬 검증만 완료했다. 서버 전용 `fail_generation_atomic`·`generation_reap_candidates`·`generation_refund_audit`를 사용한다. 앱 전환 전 기존 유료 대기 건을 비우고 주문 연결을 확인한다. [검증 내역](../../docs/rebuild/common/sprint-B.md)

## 새 변경 절차
1. 다음 번호로 `000N_<이름>.sql` + `000N_<이름>_verify.sql`.
2. 마이그레이션:
   - 함수는 `security definer` + `set search_path = ''`(이름은 `public.<테이블>`로 전부 명시), `revoke … from anon, authenticated`, 필요한 역할에만 `grant`.
   - 새 테이블은 RLS 켜기, 기본은 service_role만.
   - 돈·크레딧 판단은 함수 안에서 행 잠금과 함께 한 번에.
   - 적용된 파일은 고치지 않는다. 새 번호에서 `create or replace`.
3. verify: `begin; … rollback;`, 픽스처를 만들어 경계 사례 단언, 성공 시 `VERIFY_OK`. 기존 데이터에 의존하지 않는다.
4. 드라이런: 마이그레이션 + verify를 한 트랜잭션으로 이어 붙여 롤백 실행 → `VERIFY_OK`.
5. **운영 적용은 사용자 확인 후.** 적용 후 이 목록과 관련 문서를 갱신.
- 데이터 삭제·이름 변경·대량 업데이트는 별도 확인. 기본은 추가형 변경.

0023 [실행 임대와 outbox](0023_generation_delivery.sql)는 0022가 필요하다. [검증 SQL](0023_generation_delivery_verify.sql)과 서명 스케줄을 확인한다. 0024는 개인정보 작업용으로 예약했으나 스키마 변경이 없어 비었다.

0025 [주문 조건 고정](0025_payment_terms.sql)은 결제 API 전환 전에 적용하고 [검증 SQL](0025_payment_terms_verify.sql)로 확인한다. [검증 내역](../../docs/rebuild/common/sprint-EF.md)은 로컬 실험 결과다.

0026 [탈퇴 시 내부 기록 보관](0026_detach_billing_records.sql)은 0008·0012·0015·0022 다음에 적용한다. 계정과 작품은 지우고 주문·원장·닉네임·생성 기록은 `former_user_id`와 `withdrawn_*`에 남긴다. 전체 파기는 `purge_withdrawn_account`를 쓴다. Supabase 대시보드에서 회원을 직접 지우면 프로필·생성 기록이 보관되지 않는다. 보관 기간은 1년이고 자동 파기는 아직 없다. **처리방침·약관의 바뀐 문구를 검토·공지하기 전에는 운영에 적용하지 않는다.**

0027 [결제 전 확인과 통지 기록](0027_payapp_request_check.sql)은 0025·0026 다음, **앱보다 먼저** 적용한다. 없으면 결제 전 확인이 실패해 모든 결제가 막힌다. 두 검증 SQL은 로컬에서만 실행했다.

0028 [저장 자세 접근과 작품 연결](0028_saved_pose_access.sql)은 저장 자세·모음·좋아요를 서버 전용으로 바꾸고, 작품을 지우면 연결한 자세를 구도만 공개로 낮춘다. `migrations/0015`·`0016`만 있으면 0026·0027과 관계없이 먼저 적용할 수 있고 앱 변경이 필요 없다. 적용할 때 이미 지운 작품을 가리키는 자세도 정리하므로, 먼저 대상 건수를 조회해 확인받는다. 로컬에서만 검증했다.

0029 [쓰지 않는 열과 함수 삭제](0029_drop_unused_columns.sql)는 `wallets.free_balance`·`free_refilled_at`, `job_outbox.payload`, `job_delivery_failures.dlq_id`와 `creator_works`를 지운다. 0010·0022·0023 다음이면 되고 앱 변경은 필요 없다. 0030 [색인 작업의 `source_revision` 삭제](0030_drop_index_source_revision.sql)는 0019만 있으면 된다. 둘 다 사용자가 승인한 예외적인 삭제이며 **적용하면 백업 없이는 값을 되돌릴 수 없다.** 적용 직전에 백업을 확인하고, 운영 앱이 `creator_works_page_v2`를 쓰는 버전인지 확인한다. 지운 이름을 읽는 0004·0005·0012·0014·0019의 검증 SQL은 적용한 뒤에는 실패하므로 다시 돌리지 않는다. 로컬에서만 검증했다.

0031 [정책 값 표](0031_service_policy.sql)는 단가·회복 시간·시간당 횟수·다시 만들기 횟수를 `service_policy` 한 행으로 옮기고, 캐릭터 등록 하루 제한과 관리자 변경 함수(이력 포함)를 더한다. 0025와 **0029 다음, 앱보다 먼저** 적용한다(0029가 없으면 멈춘다). 적용만으로 바뀌는 규칙은 없다. 뒤에 `enqueue_metered_generation`·`enqueue_quality_retry`를 다시 만들 때는 숫자 대신 `current_service_policy()`를 쓴다. 로컬에서만 검증했다. [바꾸는 법](../../docs/rebuild/common/2026-12-27-service-policy.md)

0032 [무료 생성 3회](0032_free_generations_3.sql)는 0031 다음이며 바뀐 약관이 든 앱 배포와 함께 적용한다. 무료 10회를 전제로 한 이전 검증 SQL은 적용한 뒤에는 실패할 수 있다. 로컬에서만 검증했다.

0033 [평가 이유와 평가 창](0033_result_feedback_reasons.sql)은 0021 다음이면 된다. `result_feedback`에 이유·평가한 곳·창을 띄운 시각을 더하고, 창을 띄울지(완성 3장마다 한 번, 작품마다 한 번)를 `offer_generation_feedback`이 정한다. 앱은 0033이 없어도 동작한다(평가만 저장, 창 없음).

0034 [작품 장르와 따라 만들기](0034_work_genre_and_follows.sql)는 0016 다음이면 된다. `generations.genre`, 남의 공개 작품으로 만든 그림의 기록 `generation_follows`, 기록 함수 `record_generation_follow`, 정렬·기간·장르를 받는 `feed_items_v2`를 더한다. 인기는 완성된 그림만, 한 작품에 한 사람 한 번으로 센다. 앱은 0034가 없어도 동작한다(예전 순위, 장르·기간 칩 없음).

0035 [서비스 만족도 조사](0035_service_survey.sql)는 순서 제약이 없다. 응답 `service_surveys`, 띄운 기록 `service_survey_prompts`, 함수 `offer_service_survey`(완성 5장부터, 7일 뒤 다시, 두 번 닫으면 그만, 응답 뒤 90일 쉼)·`close_service_survey`·`submit_service_survey`(하루 5번)·`service_survey_summary`(관리자)를 더한다. 앱은 0035가 없어도 동작한다(묻지 않고, 의견 보내기는 잠시 후 안내).

0036 [내 그림체](0036_drawing_styles.sql)는 0015와 0016 다음이다. `drawing_styles`(계정당 5개, 그림 1~3장), 함수 `create_drawing_style`, 뺀 그림·지운 그림체·탈퇴 계정의 그림을 `account_object_cleanup`에 넣는 트리거를 더하고, `image_owner_can_read`에 본인 그림체 그림을 더해 다시 만든다(이후 이 함수를 바꿀 때는 0036을 기준으로). 앱은 0036이 없어도 동작한다(메뉴는 준비 중 안내, 작업실 카드 없음).

0037 [캐릭터 그림은 비공개](0037_character_pictures_private.sql)는 0028 다음이다. 캐릭터 그림(`kind='concept'`)은 작품이 아니므로 공개된 것을 비공개로 돌리고, 제약 조건으로 다시 공개하지 못하게 한다. 저장 자세에 붙이는 결과도 장면만 받는다. 앱은 0037이 없어도 동작한다. 2026-12-31 운영 적용: 공개된 3건을 비공개로 바꿨고 드라이런과 적용 후 검증이 `VERIFY_OK`였다.

0038 [캐릭터 공유 구조](0038_shared_characters.sql)는 0016·0026·0031·0036 다음이다(0037과는 순서가 없다). `characters.visibility`(기본 `private`)와 담은 기록 `character_saves`를 더하고, 사용 판단을 `can_use_character` 하나로 모은다. 작품은 캐릭터 주인이 아니라 만든 회원에게 속한다. 남의 작품에 쓰인 캐릭터는 만든 회원이 탈퇴해도 주인 없이 남고 원본 그림도 지우지 않는다(`purge_withdrawn_account`가 비운다). 이런 회원을 Supabase 대시보드에서 직접 지우면 외래 키 때문에 실패하므로 `delete_account_v2`를 쓴다. `delete_account_v2`·`purge_withdrawn_account`·`image_owner_can_read`·`generation_character_snapshot`을 다시 바꿀 때는 0038을, `enqueue_*`는 적용된 정의를 기준으로 한다. 공유를 켤 때 권한을 확인한 시각은 `share_confirmed_at`에 남는다. 적용만으로 회원에게 바뀌는 것은 없고, 앱은 0038이 없어도 동작한다(공유 스위치가 보이지 않는다). **2026-12-31 운영 적용**: 롤백 드라이런과 적용 직후 검증이 모두 `VERIFY_OK`였다. 공유 화면이 든 앱보다 먼저 적용했다.
