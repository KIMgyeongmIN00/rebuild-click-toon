[루트 AGENTS.md](../../../AGENTS.md)

# 변수로 보는 테스트 조건

적은 날: 2026-12-26

[테스트 목록과 형식](test-catalog.md) · [DB 변수 전체 색인](test-variable-index.md) · [권한·개인정보 검수](sprint-CH.md)

코드와 DB에 실제로 있는 변수를 기준으로, 어떤 변수가 서로 엮여 있고 어떤 행동이 읽고 바꾸는지 정리했다. 기준은 `supabase/bootstrap` 0001~0030, `supabase/migrations` 0015·0016, `app`·`lib`·`components`다. 0026~0030은 아직 운영 DB에 적용하지 않았다.

- **1장**은 같은 변수가 되풀이해 쓰이는 방식이다. 새 기능의 테스트는 여기서 출발한다.
- **2장**은 변수마다 엮인 변수와 쓰는 행동, **3장**은 반대로 행동마다 읽고 바꾸는 변수다.
- **4장**은 같은 값이 여러 곳에 따로 적힌 변수와 쓰지 않는 변수, **5장**은 상태 흐름, **6장**은 검사의 빈틈이다.

표기: `테이블.열`은 DB, `대문자`는 환경 변수나 코드 상수, `ct_`·`clicktoon:`은 브라우저 저장값이다.

## 1. 변수 재사용 패턴

| 패턴 | 같은 뜻으로 쓰는 변수 | 어떻게 재사용되나 | 테스트에서 확인할 것 |
| --- | --- | --- | --- |
| **P1 소유자** | 세션 `user.id` = `owner`(작품·캐릭터·자세·모음·평가) = `user_id`(지갑·원장·주문·이용권·프로필·좋아요) = `owner_id`(검색 자료). 탈퇴 뒤에는 `former_user_id` | 회원 행동 대부분이 이 값으로 행을 고른다. 이름은 달라도 모두 같은 회원 ID다 | 같은 요청을 본인과 타인으로 실행. 타인은 404와 변경 0건 |
| **P2 작품 ID** | `generations.id` = `generation_id`(9개 테이블) = `saved_poses.result_generation_id` = `credit_ledger.ref`(차감·반환) = `composition_key`의 `result:<id>` | 작품 하나가 차감, 발행, 평가, 좋아요, 검색, 자세를 묶는다. `result_generation_id`와 `ref`에는 외래 키가 없다 | 작품을 지운 뒤 연결된 변수마다 남는지, 지워지는지, 비워지는지 |
| **P3 주문 ID** | `payment_orders.order_id` = `user_plans.payment_order_id` = `credit_ledger.generation_order_id` = `payapp_notices.order_id` = 지급 원장의 `ref`(`plan:<id>`) | 지급한 주문과 크레딧을 쓴 주문을 이 값으로 맞춘다 | 지난 주문의 취소·반환이 현재 이용권을 바꾸지 않는지 |
| **P4 상태** | `status`(작품·발행·주문·색인·AI 호출) | 이름은 같지만 허용하는 값이 테이블마다 다르다. 다음 행동을 할 수 있는지 정한다 | 끝난 상태에서 같은 행동을 다시 실행해도 변화가 없는지 |
| **P5 중복 방지 키** | `idempotency_key`, `(reason, ref)`, `payment_key`, `message_id`, `(generation_id, user_id)`, 진행 중 작품의 `owner` | 유일 제약이 두 번째 실행을 막는다 | 같은 키 두 번, 같은 키와 다른 내용, 순서를 바꾼 실행 |
| **P6 기한과 임대** | `execution_id`+`execution_expires_at`, `lease_token`+`lease_expires_at`, `delivery_expires_at`, `current_period_end`, `run_after` | 항상 '누가 잡았나'와 '언제까지'가 짝이다. 토큰이 다르거나 기한이 지나면 쓰지 못한다 | 기한 직전과 직후, 옛 토큰으로 늦게 저장 |
| **P7 시점 고정** | `character_snapshot`, `payment_orders.amount`·`credits`, `generation_order_id`, `withdrawn_*` | 원본이 나중에 바뀌어도 당시 값을 쓰려고 복사한다 | 복사한 뒤 원본을 바꾸고 결과가 그대로인지 |
| **P8 공개 범위** | `generations.visibility`, `saved_poses.visibility` → 검색 자료의 `corpus`·`visibility` | 값 하나가 피드, 좋아요, 이미지, 제목, 검색을 함께 연다 | 공개 → 비공개 뒤 다섯 곳이 모두 닫히는지 |
| **P9 파일 경로** | `result_path`, `render_path`, `ref_path`, `thumb_path`, `avatar_path` → `image_object_map.source_path` → `r2_key` | 업무 테이블은 경로만 갖고 실제 파일은 매핑에서 찾는다 | 행 삭제, 매핑 삭제, 파일 삭제 중 일부만 성공한 경우 |
| **P10 삭제 표시** | `deleted_at`(캐릭터·자세), `copy_state = deleted`(파일) | 행은 남기고 읽을 때마다 걸러 낸다 | 목록, 상세, 생성, 이미지에서 모두 빠지는지 |
| **P11 스위치** | `GENERATION_*`, `*_RAG`, `RAG_AUTO_INDEX`, `PAYAPP_OPEN`, `PRE_ANALYSIS_MODE` | 꺼져 있으면 앞 조건과 관계없이 외부 호출이 없다 | 켬과 끔 각각의 호출 횟수 |
| **P12 시간 창 집계** | `created_at` + `owner`(정책 기록, 원장, 구도 사용) | 남은 횟수를 저장하지 않고 최근 기록을 세어 계산한다 | 창의 경계 시각, 원본 행을 지운 뒤에도 횟수가 유지되는지 |

```mermaid
flowchart LR
  U["user.id = owner = user_id"] --> G["generations.id"]
  U --> C["characters.id"] -->|character_snapshot| G
  U --> O["payment_orders.order_id"] -->|payment_order_id| P["user_plans.plan_id"]
  P --> W["wallets.balance"]
  G -->|"ref"| L["credit_ledger"]
  O -->|"generation_order_id, plan:ref"| L
  L --> W
  G -->|generation_id| J["job_outbox.status"]
  G -->|result_generation_id| S["saved_poses.visibility"]
  G -->|result_path| M["image_object_map.copy_state"]
  G --> V["generations.visibility"]
```

## 2. 변수별 연결과 사용

'엮인 변수'는 그 값이 바뀌거나 비면 함께 달라지는 변수다.

### 계정과 동의

| 변수 | 엮인 변수 | 읽는 행동 | 바꾸는 행동 |
| --- | --- | --- | --- |
| `user.id` | P1의 모든 소유자 변수 | 로그인이 필요한 모든 행동 | 가입, 탈퇴 |
| `user_metadata.agreements` `age14`·`terms`·`privacy` | `agreement_versions`, `AGREEMENTS[].version` | 페이지 이동, 탈퇴를 뺀 회원 `POST` 전체 | 동의 화면. 버전을 올리면 저장값은 그대로여도 다시 받는다 |
| `agreements.photo` | 버전과 비교하지 않음 | 사진에서 자세 가져오기 | 동의 화면, 사진 기능 안의 동의 |
| `user_metadata.analytics_consent` | `clicktoon:cookie-consent`, `clicktoon:cookie-consent-synced`, `clicktoon:geo` | 서버와 브라우저의 분석 전송 | 쿠키 허용·거부, 로그인 때 동기화. 계정의 거부가 우선 |
| `app_metadata.role` | `user_plans.plan_id = admin`과 **별개** | 관리자 화면, 환불 | Supabase 관리자만 |
| `ct_demo` | `ADMIN_DEMO_SECRET`, `generations.model = demo`, `job_outbox.mode = demo` | 생성, 다시 만들기, 평가, 색인 제외 | 관리자 시연 주소 |

### 이용권과 크레딧

| 변수 | 엮인 변수 | 읽는 행동 | 바꾸는 행동 |
| --- | --- | --- | --- |
| `user_plans.plan_id` | `source`, `payment_order_id`, `current_period_end`, `plans.kind`, `payment_orders.status` | 잔액 조회, 생성, 주문, 결제 직전 확인, 시간당 한도 제외 | 가입(`free`), 결제 완료, 취소 통지, 관리자 플랜 부여·해제 |
| `user_plans.current_period_end` | `plan_id`, `wallets.balance` 사용 가능 여부 | 유효 플랜 계산, 차감, 주문, 탈퇴 확인 | 결제 완료(1개월) |
| `wallets.balance` | `credit_ledger.delta`(유료), `current_period_end` | 잔액 조회, 생성, 환불 견적, 탈퇴 기록 | 결제 완료 +, 생성 −, 실패 반환 +, 만료 정리 0, 취소 통지 0 |
| `credit_ledger` `reason`·`ref`·`bucket`·`delta` | `generations.id`, `order_id`, `wallets.balance` | 무료 횟수 계산, 실패 반환, 회수 후보, 사용 내역 | 결제 완료, 생성, 실패 반환, 만료, 취소 통지, 탈퇴 기록 파기 |
| `credit_ledger.generation_order_id` | `payment_order_id`, `bucket = paid` | 실패 반환, 회수 후보, 관리자 주문 조회 | 유료 차감 때 트리거가 기록 |
| `plans.daily_free_credits` | `credit_ledger.created_at`(24시간), `bucket = free` | 남은 무료 횟수 | SQL로만 |
| `generation_credit_cost()` 포즈 20·컨셉 10 (`service_policy`, 0031) | `generations.kind`, `wallets.balance` | 차감, 잔액 표시, 판매 조건 버전 | SQL로만 |
| `generation_policy_events.created_at`·`event_kind` | `owner`, `plan_id`(관리자 제외) | 새 생성의 시간당 3회 | 새 생성, 다시 만들기. 작품을 지워도 남는다 |
| `reference_pose_policy_events.created_at` | `owner`, `plan_id`(관리자 제외) | 사진 분석의 시간당 3회 | 사진 분석 시작. 실패해도 줄지 않는다 |

### 주문과 결제

| 변수 | 엮인 변수 | 읽는 행동 | 바꾸는 행동 |
| --- | --- | --- | --- |
| `payment_orders.status` | `fail_code`, `payment_key`, `plan_id` | 결제 직전 확인, 결제 완료, 취소, 환불, 다시 열기, 결제 화면 | 주문(`pending`), 결제 완료(`paid`·`failed`), 취소·다시 열기(`canceled`) |
| `payment_orders.amount`·`credits`·`pack_id` | `plans.price_krw`·`monthly_credits`(주문 때만), 통지의 `price` | 결제 직전 확인, 결제 완료, 지급, 환불 견적 | 주문 때 한 번. 이후 바뀌지 않음 |
| 요청 `version` | `payapp_offer()` ← `plans`, `generation_credit_cost()` | 주문(`PLAN_CHANGED`) | 가격·지급량·생성 비용이 바뀌면 자동으로 달라짐 |
| `payment_orders.payment_key` | `payapp_notices.mul_no`, `orig_mul_no` | 취소, 환불, 주문 찾기 | 결제 완료, 취소 |
| `payment_orders.fail_code` | `status` | 결제 직전 확인, 관리자 화면 | 다시 열기(`REOPENING`·`REOPENED`), 중복 결제, 탈퇴 후 결제 |
| `payment_orders.user_id` | `former_user_id`, `account_deleted_at` | 모든 결제 행동 | 주문, 탈퇴(비움), 탈퇴 기록 파기 |
| `payapp_notices` `pay_state`·`outcome`·`times` | `order_id`, `mul_no` | 다시 열기, 관리자 주문 조회 | 결제 직전·완료·취소 통지, 환불 |
| `PAYAPP_LINKKEY`·`LINKVAL`·`USERID` | 통지의 서명 값 | 모든 PayApp 통지 | 운영자 설정 |
| `PAYAPP_OPEN`·`PAYAPP_TESTERS` | 회원 이메일 | 요금 화면, 주문 | 운영자 설정 |

### 캐릭터와 생성

| 변수 | 엮인 변수 | 읽는 행동 | 바꾸는 행동 |
| --- | --- | --- | --- |
| `characters.deleted_at` | `owner`, `ref_path` 읽기 권한, `character_snapshot` | 목록, 생성, 다시 만들기, 이미지 보기 | 캐릭터 삭제 |
| `characters.name`·`meta`·`ref_path` | `character_snapshot` | 생성(스냅샷 복사), 목록 | 등록, 수정, 컨셉아트 채택 |
| `generations.status` | `result_path`, `execution_*`, `credit_ledger`, `job_outbox.status` | 진행 중 1건 확인, 상태 조회, 삭제, 공개, 평가, 다시 만들기, 색인, 회수 | 생성·다시 만들기, 실행 시작, 완료, 실패, 회수, 실행 반납 |
| `generations.kind` | 생성 비용, 색인·평가·장면 복원 대상 | 차감, 평가, 색인, 다시 만들기 | 생성 때 한 번 |
| `generations.result_path` | `status = done`, `execution_result_path`, `source_path` | 상세, 공개, 피드, 색인, 회수 제외 | 완료, 작품 삭제 |
| `generations.pose` | `figures` ≤ `MAX_FIGURES`, 등장 캐릭터 ID, `figure_layout` | 실행, 다시 만들기, 장면 복원, 공개 상세, 자세 색인 | 생성 때 한 번 |
| `idempotency_key` | `owner`, 요청 내용 전체, 정책 기록의 같은 키 | 생성, 러프로 컨셉아트, 다시 만들기 | 요청마다. 화면에서 키를 보내는 행동은 다시 만들기뿐이다. 새 생성은 서버가 매번 새 키를 만들어, 연속 요청은 진행 중 `status`가 막는다 |
| `generation_policy_events.root_id` | `event_kind = quality_retry`, `owner` | 다시 만들기 2회 한도 | 다시 만들기. 결과를 지워도 남는다 |
| `generation_policy_events.character_snapshot` | `characters`의 현재 값 | 실행, 다시 만들기(현재 값과 같아야 함) | 생성 때 한 번 |

### 작업 실행

| 변수 | 엮인 변수 | 읽는 행동 | 바꾸는 행동 |
| --- | --- | --- | --- |
| `execution_id`·`execution_expires_at` | `execution_stage`, `status` | 실행 시작, 단계 저장, 실패 처리, 회수 | 실행 시작, 단계 저장, 실행 반납, 배달 실패 통지 |
| `execution_stage` | `execution_id`, `execution_result_path` | 재배달 때 다시 보낼지 판단 | `claimed` → `submitted` → `reserved` → `stored` |
| `execution_result_path`·`execution_output` | `result_path`, 파일 존재 여부 | 결과 복구, 실패 처리 제외 | 결과 예약, 예약 취소 |
| `generations.updated_at` | `status` | 회수(대기 20분, 실행 150분) | 상태와 단계가 바뀔 때 |
| `job_outbox.status`·`attempts` | `mode`, `publish_after`, `lease_token`, `delivery_expires_at` | 발행(6회까지), 실행 시작 | 생성, 발행 성공·실패 |
| `job_outbox.message_id` | `job_delivery_failures.message_id` | 배달 실패 통지 | 발행 성공 |
| `GENERATION_EXECUTION_LEASE` | `GENERATION_OUTBOX_PUBLISH`(둘 다 켜야 발행) | 생성, 다시 만들기, 실행, 발행, 회수 | 운영자 설정 |
| `QSTASH_TOKEN`, `QSTASH_*_SIGNING_KEY`, `APP_URL` | 요청 주소와 서명 | 생성 접수, 서버 작업 전체 | 운영자 설정 |

### 공개, 자세와 이미지

| 변수 | 엮인 변수 | 읽는 행동 | 바꾸는 행동 |
| --- | --- | --- | --- |
| `generations.visibility` | `status`, `result_path`, `published_at`, 검색 자료의 `corpus` | 피드, 좋아요, 공개 이미지, 인기 순위, 작가 화면, 검색 | 작품 공개 범위 변경 |
| `saved_poses.visibility` | `result_generation_id`, `deleted_at` | 피드, 좋아요, 공개 이미지, 인기 순위, 작가 화면, 검색 | 자세 저장, 연결한 작품 삭제(0028: 구도만 공개로 낮춤) |
| `saved_poses.result_generation_id` | `generations.owner`·`status`, `visibility = with_image` | 연결 그림 공개, 피드, 중복 카드 제외 | 자세 저장, 연결한 작품 삭제(0028: 비움) |
| `saved_poses.deleted_at` | `visibility`, `thumb_path` 읽기 권한 | 자세를 읽는 모든 행동 | 자세 삭제 |
| `saved_poses.collection_id` | `pose_collections.owner` | 내 자세 목록 | 자세 저장(API가 모음 주인을 확인) |
| `composition_likes`·`generation_likes` | `visibility`, `user_id` | 피드, 인기 순위, 작가 화면 | 좋아요, 취소 |
| `composition_uses.composition_key` | `user_id` 또는 `visitor_hash`, 하루 1회 | 사용 횟수, 피드 순위 | 이 구도로 만들기 |
| `creator_profiles.nickname` | 대소문자 구분 없는 유일 제약, `NICKNAME_MIN`·`MAX` | 피드, 작가 화면, 관리자 주문 찾기 | 첫 조회 때 자동 생성, 프로필 수정 |
| `image_object_map.copy_state` | `source_bucket`·`source_path`, `r2_key` | 모든 이미지 읽기, 색인 | 업로드(`verified`), 삭제(`deleted`). 삭제 뒤에는 되살릴 수 없다 |
| `account_object_cleanup.run_after` | `bucket`, `object_path`, `is_folder` | 탈퇴 파일 정리 | 탈퇴(20분 뒤), 정리 실패(10분 뒤 재시도) |

### 검색과 평가

| 변수 | 엮인 변수 | 읽는 행동 | 바꾸는 행동 |
| --- | --- | --- | --- |
| `visual_index_jobs`·`pose_example_jobs`의 `status`·`attempts` | `lease_token`, `next_attempt_at`, `RAG_AUTO_INDEX_MAX_ATTEMPTS` | 자동 색인 | 작품 완료(트리거), 색인 시작·완료·실패 |
| `visual_index_daily_usage.claims`·`pose_example_daily_usage.claims` | `day`, `RAG_AUTO_INDEX_DAILY_LIMIT`·`_POSE_DAILY_LIMIT` | 색인 시작 | 색인 시작 |
| `visual_embeddings.corpus`·`visibility` | `generations.visibility`, `owner_id` | 생성의 검색 | 색인 저장, 공개 범위 맞추기 |
| `analysis_version`·`embedding_model`·`summary_version` | `SCENE_ANALYSIS_VERSION`, `EMBEDDING_MODEL_DEFAULT`, `POSE_SUMMARY_VERSION` | 검색. 값이 다르면 제외 | 색인 저장 |
| `result_feedback.rating` | `target`, `rag_used`, `generations.status`·`kind`·`model` | 평가 표시, 관리자 집계 | 결과 평가, 사진 자세 평가 |
| `PRE_ANALYSIS_MODE` | `PRE_ANALYSIS_RAG`(모드가 켜져야 의미가 있음), `GENERATION_RAG` | 생성 실행 | 운영자 설정 |
| `PHOTO_POSE_RAG` | `pose_examples.enabled` | 사진 분석 | 운영자 설정 |

## 3. 행동별 변수

왼쪽 변수부터 차례로 확인하며, 하나라도 어긋나면 오른쪽은 바뀌지 않는다.

| 행동 | 읽는 변수(확인 순서) | 바꾸는 변수 |
| --- | --- | --- |
| 가입 | — | `user.id`, `wallets.balance` = 0, `plan_id` = `free` |
| 동의 저장 | `user.id`, `agreements` | `agreements`, `agreement_versions` |
| 탈퇴 | `user.id`, `current_period_end`(손실 동의) | P1 변수 전부 삭제. `former_user_id`, `withdrawn_*`, `run_after` 기록 |
| 주문 | `user.id`, `agreements`, `PAYAPP_OPEN`, 요청 `version`, `plan_id`, `current_period_end` | `payment_orders` 새 행(`pending`) |
| 결제창 다시 열기 | 위 변수 + 앞 주문의 `status`, 통지의 `mul_no` | 앞 주문의 `fail_code`·`status`, 새 `order_id` |
| 결제 직전 통지 | 서명, `order_id`, `user_id`, `status`, `fail_code`, `amount`, `plan_id`, `current_period_end` | `payapp_notices` |
| 결제 완료 통지 | 서명, `amount`, `payment_key`, `user_id`, `plan_id`, `current_period_end` | `status`, `payment_key`, `plan_id`, `current_period_end`, `balance`, `credit_ledger` |
| 취소 통지 | 서명, `order_id`, `payment_key`, `payment_order_id` | `status`, 현재 이용권이면 `plan_id`·`balance`·`credit_ledger` |
| 관리자 환불 | `app_metadata.role`, `status`, `payment_key`, `amount` | `payapp_notices`. 나머지는 취소 통지가 바꾼다 |
| 캐릭터 등록·수정 | `user.id`, `agreements`(등록), 파일 크기·형식, `owner`(수정) | `characters.*`, `copy_state` |
| 캐릭터 삭제 | `owner`, `deleted_at` | `deleted_at` |
| 새 생성 | `user.id`, `agreements`, `pose`, `provider`, `ct_demo`, `QSTASH_TOKEN`, `characters.owner`, `idempotency_key`, 진행 중 `status`, `created_at`(1시간), 무료 횟수, `balance` | `generations` 새 행, `character_snapshot`, `credit_ledger`, `balance`, `job_outbox` |
| 다시 만들기 | `user.id`, `agreements`, `pose`, `idempotency_key`, 진행 중 `status`, 원본 `status`, `root_id` 횟수, `character_snapshot` | `generations` 새 행, `root_id` 기록, `job_outbox`. **크레딧과 시간당 횟수는 그대로** |
| 실행 | 서명, `status`, `execution_*`, `character_snapshot`, `pose` | `execution_*`, `status`, `result_path`, `model`, `copy_state` |
| 완료 | `status`, `execution_id` | `status`, `result_path`, 색인 작업 새 행 |
| 실패·회수 | `status`, `result_path`, `execution_*`, `updated_at`(회수), `credit_ledger`, `generation_order_id` | `status`, `error_message`, `credit_ledger`, `balance` |
| 작품 삭제 | `owner`, `status` | 작품과 `generation_id`로 묶인 행, 연결한 자세의 `result_generation_id`·`visibility`, `copy_state` |
| 작품 공개 변경 | `owner`, `status`, `result_path` | `visibility`, `published_at` |
| 자세 저장 | `user.id`, `agreements`, `collection_id`의 `owner`, `result_generation_id`의 `owner`·`status` | `saved_poses` 새 행, `copy_state` |
| 자세 삭제 | `owner`, `deleted_at` | `deleted_at` |
| 좋아요 | `user.id`, `visibility`, `deleted_at` | `*_likes` |
| 공개 이미지 | `visibility`, `result_generation_id`, `status`, `copy_state` | — |
| 비공개 이미지 | `user.id`, `copy_state`, 경로를 가진 행의 `owner`·`deleted_at` | — |
| 사진에서 자세 | `user.id`, `agreements`, `agreements.photo`, 파일 크기, `created_at`(1시간), `PHOTO_POSE_RAG` | `reference_pose_policy_events`, `reference_pose_usage`, `result_feedback` |
| 결과 평가 | `owner`, `status`, `kind`, `model` | `rating` |
| 자동 색인 | 서명, `RAG_AUTO_INDEX`, `claims`, `status`, `lease_token` | 검색 자료, 색인 작업의 `status`, `claims` |

## 4. 정리가 필요한 변수

### 같은 값이 여러 곳에 적힌 변수

한쪽만 바꾸면 화면과 서버가 어긋난다. 값을 바꾸는 테스트에서는 아래 위치를 모두 확인한다.

| 값 | 적힌 곳 | 어긋날 때 |
| --- | --- | --- |
| 시간당 3회 | 생성 SQL, 사진 분석 SQL, `hourly-usage.tsx`의 `3 - used`, 안내 문구 | 화면의 남은 횟수와 실제 한도가 다름 |
| 다시 만들기 2회 | 다시 만들기 SQL, `api/generations/[id]`의 `2 - count` | 버튼은 보이는데 서버가 거절 |
| 한 장면 2명 | `MAX_FIGURES`, 사진 분석의 `MAX_PEOPLE`, `photo-scene.ts`·`saved-scenes.ts`의 `.max(2)` | 사진이나 저장 자세만 옛 한도로 남음 |
| 생성 비용 20·10 | `service_policy`(0031), `quota.ts`의 기본값, 약관·환불 문구 | 안내 금액과 실제 차감이 다름 |
| 무료 10회 | `plans.daily_free_credits`, 홈·가입·요금·약관 등의 문구 | 안내 횟수와 실제 횟수가 다름 |
| 사진 4 MiB | `SERVER_MAX_BYTES`(화면), 사진 분석 API 안의 숫자 | 화면은 통과하고 서버가 거절 |
| 결과 썸네일 120 KiB·480px | `result-thumb.tsx`, `result-images.ts` | 만든 썸네일을 서버가 거절 |
| 버킷 `renders`·`results` | `api/generate`와 `generation/run.ts`, `supabase/server.ts`와 `rag/index-job.ts` | 올린 곳과 읽는 곳이 달라짐 |

이름은 같지만 뜻이 다른 변수도 있다. `MAX_BYTES`는 캐릭터 원본 10 MiB, 사진 원본 10 MiB, 결과 썸네일 120 KiB에 각각 쓰인다. `RATE_VERSION`은 AI 호출 기록과 예상 비용에서 서로 다른 값이다.

### 저장하지만 판단에 쓰지 않는 변수

이전에 있던 5개(`wallets.free_balance`·`free_refilled_at`, `job_outbox.payload`, `visual_index_jobs.source_revision`, `job_delivery_failures.dlq_id`)는 0029·0030에서 지웠다. 두 SQL은 아직 운영 DB에 적용하지 않았으므로 운영에는 남아 있다. **무료 횟수는 원장으로 확인한다.**

`image_object_map.source_version`은 여기에 해당하지 않는다. 앱은 읽지 않지만 `backfill-visual-embeddings.mjs`와 `copy-image-storage-r2.mjs`가 옛 저장소에서 옮긴 이미지인지 판단할 때 읽는다. `verified_at`은 `copy_state = verified`인 행에 반드시 있어야 하는 값이다.

## 5. 상태 흐름과 항상 지켜야 하는 것

| 변수 | 흐름 | 되돌아갈 수 있나 |
| --- | --- | --- |
| `generations.status` | `queued` → `processing` → `done` 또는 `failed`. 대기에서 바로 `failed`도 가능 | 유료 요청 전이면 `processing` → `queued`. 끝난 상태는 바뀌지 않음 |
| `execution_stage` | `claimed` → `submitted` → `reserved` → `stored` | 저장이 확인되지 않으면 `reserved` → `submitted` |
| `job_outbox.status` | `pending` → `sent`, 6회 실패하면 `failed` | 배달 기한이 지나면 `sent` → `pending` |
| `payment_orders.status` | `pending` → `paid` → `canceled`. `pending` → `failed` → `canceled`. `pending` → `canceled` | 없음 |
| `user_plans.plan_id` | `free` → 유료 → `free` | 새 주문으로 다시 유료 |
| 색인 작업의 `status` | `pending` → `processing` → `done`·`skipped`·`failed` | 재시도면 `processing` → `pending` |
| `copy_state` | `verified` → `deleted` | 없음 |

1. 같은 `generations.id`에 차감과 반환은 각각 최대 한 번이다. `done`이면 반환하지 않는다.
2. `status = failed`와 차감 반환은 함께 저장되거나 함께 취소된다.
3. 같은 `order_id`의 지급은 한 번이고 지급량은 `payment_orders.credits`와 같다.
4. `generation_order_id`가 지난 주문이면 반환해도 현재 `balance`는 늘지 않는다.
5. `owner`가 다르면 404이며 행이 있는지도 알려 주지 않는다.
6. 서명, 로그인, 동의가 없으면 DB 쓰기와 외부 호출은 0건이다.
7. `visibility`를 비공개로 바꾸면 다음 요청부터 그림을 주지 않는다. 이미 받은 브라우저에는 최대 300초(`PUBLIC_IMAGE_MAX_AGE`) 남을 수 있다.

## 6. 고친 문제와 검사의 빈틈

### 변수 연결을 조사하며 고친 문제

0028에서 고쳤고 격리 DB에서 확인했다. **운영 DB에는 아직 적용하지 않았다.**

| 문제 | 엮인 변수 | 고친 방법 |
| --- | --- | --- |
| 작품을 지우면 그 그림을 연결한 자세를 삭제할 수 없음 | `result_generation_id`가 없는 작품을 계속 가리킴 | 작품을 지우면 연결을 비우고 `visibility`를 구도만 공개로 낮춤. 이미 끊긴 자세도 정리 |
| 저장 자세·모음·좋아요를 API 없이 쓸 수 있음 | `agreements`, `collection_id` 확인을 건너뜀 | 브라우저 역할의 테이블 권한 회수 |
| 공개 자세의 `owner`를 비로그인으로 읽을 수 있음 | `visibility`가 공개면 모든 열이 열림 | 공개 읽기 정책 제거와 권한 회수 |

### 검사의 빈틈

| 빈틈 | 현재 상태 | 필요한 것 |
| --- | --- | --- |
| 차감·지급 회계 21건 | 기본 `npm test`에서 제외로 표시. 2026-12-26 직접 실행해 21건 통과 | `SPRINT_PGLITE_DIR`을 지정한 실행을 병합 전 절차에 넣기 |
| 검증 SQL 29개 중 20개 | 자동 실행기는 0010·0015·0022·0023·0025~0029만 돌린다 | 벡터 기능을 갖춘 검사 DB |
| 미완성 작품 공개(`RESULT_NOT_READY`), 이용권 없는 유료 차감(`GENERATION_MISSING_PASS`) | DB 규칙은 있으나 직접 확인하는 테스트가 없다 | 검증 SQL 추가 |
| 피드 순위 SQL `feed_items`(0034 전 대체용. `feed_items_v2`는 0034 검증 SQL이 확인) | API 테스트는 가짜 응답을 쓴다 | 검증 SQL 추가 |
| 4장의 중복 값 | 가격과 캐릭터 업로드 기준만 일치를 검사한다 | 값을 한곳에서 읽거나 일치 검사 추가 |
| 여러 사람이 동시에 실행 | 격리 DB는 연결이 하나라 순서만 바꿔 본다 | 두 연결을 쓰는 검사 서버 |
| `agreements.photo`의 버전 | 버전을 올려도 기존 사진 동의가 유효하다 | 다시 받을지 결정 후 구현 |
| 실제 PayApp·QStash·R2·OpenAI | 모두 가짜 응답 | 별도 승인 후 확인 |
