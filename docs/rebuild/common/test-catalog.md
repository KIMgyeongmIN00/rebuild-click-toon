[루트 AGENTS.md](../../../AGENTS.md)

# 테스트 목록과 형식

적은 날: 2026-12-26

[변수로 보는 테스트 조건](test-conditions.md) · [테스트 규칙](../../../scripts/AGENTS.md)

`npm test`가 실행하는 테스트의 구성이다. 파일과 건수는 적은 날 기준 127개, 822건이다(통과 791, 제외 31). '다루는 변수'의 뜻과 연결은 [조건 문서](test-conditions.md)를 따르고, 변수 이름이 아닌 것은 화면·계산 규칙이다. 브라우저 테스트는 파일 하나를 1건으로 센다.

## 형식

| 형식 | 어떻게 구성하나 | 증명하지 못하는 것 |
| --- | --- | --- |
| 순수 계산 | 실제 코드를 불러 입력을 넣고 결과를 비교. '실제 3D 모델'은 앱의 마네킹 파일을 읽음 | 화면과 DB의 연결 |
| 모듈+대역, API+대역 | 실제 코드나 API를 실행하고 DB·세션·외부 서비스만 가짜로 바꿈. 응답과 가짜가 받은 호출을 함께 비교 | DB 규칙과 실제 외부 서비스 |
| API+메모리 DB, 모듈+메모리 저장소 | 위와 같지만 가짜가 조건에 맞춰 행이나 파일을 실제로 찾고 바꿈 | SQL 자체 |
| 소스·SQL 검사 | 파일의 글자를 읽어 필요한 문장이 있거나 금지한 호출이 없는지 확인 | 실행 결과 |
| 격리 DB | 메모리 PostgreSQL에 실제 SQL을 적용하고 함수를 호출 | 여러 연결의 동시 실행, 운영 DB 상태 |
| 합성 장면 실행, 합성 자료 채점 | 정해 둔 장면이나 자료로 생성 과정을 실행하고 모델 요청이나 채점 결과를 비교 | 실제 그림의 품질 |
| 기록 대조, 파일 검사 | 저장된 평가 기록이나 이미지가 코드의 값과 맞는지 비교 | 새로 실행한 결과 |
| 실제 SDK+메모리 전송 | 실제 Sentry를 쓰되 전송만 메모리로 받음 | 실제 수신 |
| 명령 실행 | 운영 스크립트를 미리보기로 실행하고 출력 비교 | 실제 등록 |
| 브라우저 | 켜 둔 로컬 앱을 Chrome으로 조작하고 화면 값 비교 | 로그인·결제·생성의 실제 처리 |

대부분 같은 순서로 쓴다. **준비**(가짜 회원과 행) → **실행**(실제 코드 호출) → **확인**(응답, 바뀐 값, 외부 호출 횟수) 순이다. 거절을 확인할 때는 응답만 보지 않고 변경과 외부 호출이 0건인지도 본다. 소유권 검사는 같은 요청이 본인에게는 성공하는지 함께 확인한다.

`sprint-independent-*` 테스트는 제목 앞의 표시로 나뉜다. **[고정]**은 항상 지켜야 하는 규칙, **[목표]**는 `SPRINT_MODE=accept`에서만, **[기준선]**은 고치기 전 결함을 재현하므로 `SPRINT_MODE=baseline`에서만 실행한다.

## 파일별 목록

### 계정, 권한, 개인정보 (13개 파일)

| 파일 | 형식 | 다루는 변수 | 구성 | 건수 |
| --- | --- | --- | --- | ---: |
| [account-consent](../../../scripts/test-account-consent.cjs) | 모듈+대역 | `analytics_consent` | 가짜 계정 하나를 여러 브라우저가 쓰는 순서를 재현하고 최종 허용 값을 비교 | 6 |
| [tab-session](../../../scripts/test-tab-session.cjs) | 모듈+대역 | 로그인 세션 | 다른 탭의 로그인·로그아웃 알림을 흉내 내고 화면별 이동, 집계 1회, 서버가 거부한 세션의 제자리 유지를 확인 | 6 |
| [account-delete](../../../scripts/test-account-delete.cjs) | 모듈+대역 | `withdrawn_accounts`, `run_after` | DB 삭제 성공·실패, 파일 저장소 실패, 재시도 순서별로 남은 자료 비교 | 5 |
| [account-history-api](../../../scripts/test-account-history-api.cjs) | API+대역 | `user.id` | 비로그인과 본인으로 원장·결제 내역을 불러 응답 항목 비교 | 3 |
| [admin-auth](../../../scripts/test-admin-auth.cjs) | 순수 계산 | `app_metadata.role` | 권한 값 여러 개를 넣어 정확히 일치할 때만 허용 | 1 |
| [agreements](../../../scripts/test-agreements.cjs) | 모듈+대역 | `agreements`, `agreements.photo` | 신규·기존·버전 변경 계정의 질문 항목과 페이지 이동 주소 비교 | 3 |
| [analytics](../../../scripts/test-analytics.cjs) | 모듈+대역 | `analytics_consent` | 이벤트 형식, 계정 전환, 허용 여부별 전송 건수. 전송은 가짜 | 12 |
| [creator-profile](../../../scripts/test-creator-profile.cjs) | API+대역 | `nickname`, 업로드 크기 | 닉네임 규칙표, 공개 응답 항목, 사진 바이트 검사 | 17 |
| [server-log](../../../scripts/test-server-log.cjs) | 순수 계산 | 개인정보 | 키·이메일·서명 주소가 섞인 오류를 넣고 로그에서 빠졌는지 확인 | 3 |
| [sprint-independent-guards](../../../scripts/test-sprint-independent-guards.cjs) | API+대역, 소스 검사 | `user.id`, `app_metadata.role`, PayApp 서명, `PAYAPP_OPEN`, QStash 서명 | 경로 분류표와 거절 시 DB·외부 호출 0건 확인. 고정·목표·기준선 구분 | 18 + 제외 6 |
| [sprint-privacy-auth](../../../scripts/test-sprint-privacy-auth.cjs) | API+대역 | `user.id`, `agreements`, QStash 서명 | 권한표에서 경로를 뽑아 만료 세션·미동의·무서명으로 각각 호출. 호출 0건 확인 | 61 |
| [sprint-privacy-boundaries](../../../scripts/test-sprint-privacy-boundaries.cjs) | API+대역 | `visibility`, `analytics_consent`, 업로드 크기 | 공개 → 캐시 → 철회 후 시간별 재요청, 용량 한도 앞뒤 1바이트 | 10 |
| [sprint-privacy-ownership](../../../scripts/test-sprint-privacy-ownership.cjs) | API+메모리 DB | `user.id`, `agreements.photo`, `characters.owner`, `generations.owner`, `collection_id`, `*_likes` | 같은 요청을 타인과 본인으로 실행. 타인은 404와 변경 0건, 본인은 성공 | 31 |
| [sprint-privacy-session](../../../scripts/test-sprint-privacy-session.cjs) | 소스 검사, 모듈+대역 | `user.id` | API 경로 전체가 권한표에 있는지, 계정 전환 때 이전 자료가 지워지는지 확인 | 2 |

### 결제와 크레딧 (5개 파일)

| 파일 | 형식 | 다루는 변수 | 구성 | 건수 |
| --- | --- | --- | --- | ---: |
| [beta-quota](../../../scripts/test-beta-quota.cjs) | API+대역 | `daily_free_credits`, `balance`, 시간당 `created_at`, `characters.owner`, `ct_demo`, `QSTASH_TOKEN` | DB 거절 코드별로 두 생성 API의 상태와 안내 코드 비교 | 10 |
| [payapp](../../../scripts/test-payapp.cjs) | 순수 계산 | PayApp 서명 | 서명 필드를 하나씩 바꾼 통지와 취소 요청 형식 비교 | 5 |
| [sprint-independent-accounting](../../../scripts/test-sprint-independent-accounting.cjs) | 격리 DB | `plan_id`, `current_period_end`, `daily_free_credits`, `balance`, 생성 비용, `(reason, ref)`, `generation_order_id`, `payment_orders.status`, `amount`, `payment_key`, 회수 `updated_at` | 회원·주문을 만들고 DB 함수를 순서대로 호출한 뒤 상태·원장·지갑을 함께 비교 | 0 + 제외 25 |
| [sprint-policy-orders](../../../scripts/test-sprint-policy-orders.cjs) | API+대역 | `payment_orders.status`, `amount`, 주문 `version`, `payment_key`, `fail_code`, `former_user_id`, `payapp_notices`, PayApp 서명, `agreements` | 주문, 결제 직전 확인, 완료, 취소, 다시 열기의 호출 순서와 답 비교 | 12 |
| [sprint-policy-sources](../../../scripts/test-sprint-policy-sources.cjs) | 소스 검사, 순수 계산 | 주문 `version`, 업로드 크기, 생성 비용 | 가격·업로드 기준·비용 안내가 한 출처를 따르는지 확인 | 3 |

### 생성과 작업 실행 (22개 파일)

| 파일 | 형식 | 다루는 변수 | 구성 | 건수 |
| --- | --- | --- | --- | ---: |
| [capture-frame](../../../scripts/test-capture-frame.cjs) | 순수 계산 | 출력 구도 | 화면 크기를 넣고 잘린 좌표 비교 | 3 |
| [capture-readiness](../../../scripts/test-capture-readiness.cjs) | 순수 계산 | 캡처 준비 | 보이지 않는 모델·바뀐 리그를 넣고 캡처 허용 여부 비교 | 2 |
| [capture-snapshot](../../../scripts/test-capture-snapshot.cjs) | 순수 계산 | `pose` | 캡처 시점의 카메라·관절 위치가 요청에 들어가는지 비교 | 10 |
| [character-retention](../../../scripts/test-character-retention.cjs) | 소스·SQL 검사 | `characters.owner`, 진행 중 `status` | 삭제 조건과 잠금 문장이 있는지 확인 | 3 |
| [diagnose-generation](../../../scripts/test-diagnose-generation.mjs) | 순수 계산 | `generations.status`, `job_outbox.status` | 작업 행과 큐 기록 조합별 진단 결과 비교 | 5 |
| [frame-check](../../../scripts/test-frame-check.cjs) | 순수 계산 | 구도 확인 | 관절 위치 조합별로 화면 밖 질문이 뜨는지 비교 | 8 |
| [generation-audit-migration](../../../scripts/test-generation-audit-migration.cjs) | SQL 검사 | AI 사용 기록 | 권한과 빈 값 허용 규칙 확인 | 2 |
| [generation-diagnosis](../../../scripts/test-generation-diagnosis.cjs) | 순수 함수+소스 검사 | 작업 상태, `execution_stage`, `job_outbox.last_error`, 원장 | 관리자 화면의 단계·실패 이유·반환 누락 판정과 조회 필드 제한을 확인 | 7 |
| [sentry-sourcemaps](../../../scripts/test-sentry-sourcemaps.cjs) | 임시 폴더+대역 | 소스맵 파일, 업로드 토큰 | 배포 파일에서 맵 제거, 업로드 실패 때 중단, 토큰 비노출 확인 | 4 |
| [generation-delivery](../../../scripts/test-generation-delivery.cjs) | API+대역, SQL 검사 | QStash 서명, `GENERATION_EXECUTION_LEASE`, `job_outbox.status`, `execution_id`, `execution_stage`, `execution_result_path` | 단계별 실패·재배달·늦은 완료를 재현하고 유료 요청 횟수와 상태 비교 | 43 |
| [generation-resource-security](../../../scripts/test-generation-resource-security.cjs) | API+대역 | `generations.owner`, `generations.status`, `idempotency_key`, 시간당 `created_at` | 중복·동시·거절·삭제 뒤 남은 파일과 행 비교 | 14 |
| [generation-slot-migration](../../../scripts/test-generation-slot-migration.cjs) | SQL 검사 | 진행 중 `status`, `idempotency_key` | 잠금 → 요청 키 → 진행 중 확인 순서 확인 | 2 |
| [generation-snapshot](../../../scripts/test-generation-snapshot.cjs) | 순수 계산 | `character_snapshot` | 바뀐 캐릭터, 누락·중복 스냅샷, 옛 작업 입력 비교 | 4 |
| [generation-usage](../../../scripts/test-generation-usage.cjs) | 순수 계산 | AI 사용량 | 모델 응답의 토큰 수를 정리한 값 비교 | 3 |
| [image-format](../../../scripts/test-image-format.cjs) | 순수 계산 | `result_path` | 응답 형식별 확장자 비교 | 1 |
| [job-dispatch](../../../scripts/test-job-dispatch.cjs) | 모듈+대역 | `job_outbox.status`, `generations.status` | 큐 성공·거절, 실패 기록 오류의 세 경우 비교 | 3 |
| [legacy-enqueue-migration](../../../scripts/test-legacy-enqueue-migration.cjs) | SQL·소스 검사 | `pose` | 옛 함수 권한 회수와 새 함수 사용 확인 | 3 |
| [qstash-jobs](../../../scripts/test-qstash-jobs.cjs) | API+대역 | `QSTASH_TOKEN`, QStash 서명, `generations.status` | 정상·중복·재시도·마지막 시도별 응답과 실행 횟수 비교 | 12 |
| [qstash-schedule-config](../../../scripts/test-qstash-schedule-config.cjs) | 명령 실행 | QStash 서명 | 스케줄 등록 명령을 미리보기로 실행해 출력 비교 | 1 |
| [quality-retry-api](../../../scripts/test-quality-retry-api.cjs) | API+대역 | `idempotency_key`, `root_id` | DB 거절 코드별 응답과 큐 등록 횟수 비교 | 8 |
| [reaper-timeout](../../../scripts/test-reaper-timeout.cjs) | API+대역 | QStash 서명, 회수 `updated_at` | 일부 실패가 섞인 회수의 건수와 응답 비교 | 3 |
| [resume-workshop](../../../scripts/test-resume-workshop.cjs) | API+대역, 소스 검사 | `generations.owner`, `generations.status` | 저장된 작품을 장면으로 복원, 타인 404, 쓰기 0건 | 13 |
| [unload-guard](../../../scripts/test-unload-guard.cjs) | 순수 계산, 소스 검사 | 요청 중 이탈 | 이벤트를 보내 경고 설정·해제 확인 | 3 |
| [confirm-and-wait](../../../scripts/test-confirm-and-wait.cjs) | 모듈+대역 | 사진 전송 확인 | 질문 응답·연속 클릭·무응답 순서별 요청 횟수 비교 | 6 |

### 작품, 공개와 이미지 (20개 파일)

| 파일 | 형식 | 다루는 변수 | 구성 | 건수 |
| --- | --- | --- | --- | ---: |
| [download-image](../../../scripts/test-download-image.cjs) | 모듈+대역 | `generations.owner`, 비공개 이미지 `owner` | 파일 이름 규칙과 만료·없는 원본 처리 비교 | 7 |
| [example-card-images](../../../scripts/test-example-card-images.cjs) | 파일 검사 | 홈 예시 그림 | 카드 크기 표기와 실제 이미지 너비 비교 | 1 |
| [feed-camera-restore](../../../scripts/test-feed-camera-restore.cjs) | 순수 계산 | 공개 구도 | 카메라가 있거나 없거나 잘못된 작품을 여는 결과 비교 | 5 |
| [feed-card-box](../../../scripts/test-feed-card-box.cjs) | 모듈+대역 | 공개 응답 | 비율별 카드 크기, 열 수별 CSS 위치, 공개 응답 항목 비교 | 5 |
| [feed-count-keys](../../../scripts/test-feed-count-keys.cjs) | 모듈+대역, 소스 검사 | 사용 횟수 조회 | 피드 길이별 요청 키 개수 비교 | 7 |
| [feed-pagination](../../../scripts/test-feed-pagination.cjs) | API+대역 | 피드 페이지, 정렬·기간·장르 | 주소 읽기, 다음 페이지 값, 중복 제거, 0034 적용 전 비교 | 11 |
| [character-creation](../../../scripts/test-character-creation.cjs) | API+대역 | `characters.meta`·`ref_path`, `generations.pose`, `character_assets.kind` | 고르기 규칙, 프롬프트와 이미지 순서, 생성 요청, 그림을 기다리는 캐릭터 정리, 옆·뒤 저장 비교 | 14 |
| [character-limit](../../../scripts/test-character-limit.cjs) | API+대역 | `service_policy.character_daily_limit`, `app_metadata.role` | 등록 전 횟수 사용, 초과 시 저장 0건, 실패 시 반환, 예시 파일만 제외, 관리자만 정책 변경 | 5 |
| [admin-images](../../../scripts/test-admin-images.cjs) | API+대역 | `image_object_map`, `app_metadata.role` | 관리자만 목록·원본 조회, 25장씩 커서, 지운 이미지 제외, 소유자·경로 노출 0건 | 5 |
| [service-policy](../../../scripts/test-service-policy.cjs) | 모듈+대역, 소스 검사 | `service_policy`, `plans.daily_free_credits` | 1분 보관, 실패·잘못된 값이면 마지막 값, 화면 코드에 정책 숫자 0건 | 3 |
| [home-feed-ssr](../../../scripts/test-home-feed-ssr.cjs) | 모듈+대역, 소스 검사 | 홈 첫 피드 | 비회원·회원별 첫 HTML 항목, DB 오류·지연, 캐시하지 않음, 순서 유지 확인 | 6 |
| [feed-suggestions](../../../scripts/test-feed-suggestions.cjs) | 순수 계산 | 검색 추천 | 검색어별 추천 순서 비교 | 5 |
| [home-compositions](../../../scripts/test-home-compositions.cjs) | 순수 계산 | 홈 구도 | 카드 연결 대상과 인원별 장면 비교 | 3 |
| [image-storage](../../../scripts/test-image-storage.cjs) | 모듈+메모리 저장소 | `copy_state`, 비공개 이미지 `owner` | 올리기·읽기·교체·삭제 순서별 파일과 연결표 비교 | 9 |
| [no-supabase-storage](../../../scripts/test-no-supabase-storage.cjs) | 소스 검사 | `copy_state` | 이전 저장소 호출이 남아 있지 않은지 전체 검색 | 4 |
| [popular-chart](../../../scripts/test-popular-chart.cjs) | API+대역, SQL 검사 | `generations.visibility`, `saved_poses.visibility`, `*_likes` | 동점·비공개·삭제가 섞인 순위 비교 | 12 |
| [public-image-privacy](../../../scripts/test-public-image-privacy.cjs) | API+대역 | `visibility` | 공개 응답 전체에서 회원·캐릭터 ID 검색, 비공개 404, 카드용 축소본의 크기 고정·캐시·실패 처리 | 10 |
| [public-result-title](../../../scripts/test-public-result-title.cjs) | 모듈+대역, 소스 검사 | `generations.visibility` | 공개·비공개 제목과 제목 열이 없는 DB 비교 | 5 |
| [result-feedback](../../../scripts/test-result-feedback.cjs) | API+메모리 DB, SQL 검사 | `rating`, `reason`, `surface` | 평가·이유·변경·취소, 타인, 창을 띄울지, 0021·0033 적용 전 비교 | 14 |
| [result-thumbs](../../../scripts/test-result-thumbs.cjs) | API+대역 | `generations.owner`, 업로드 크기 | 목록 페이지와 썸네일 바이트 검사 | 4 |
| [result-title](../../../scripts/test-result-title.cjs) | API+대역 | `generations.owner`, `generations.status` | 제목 규칙표, 타인·미완료 쓰기 0건, 캐릭터 그림은 목록과 제목에서 제외 | 7 |
| [saved-poses-api](../../../scripts/test-saved-poses-api.cjs) | 모듈+대역 | `saved_poses.visibility`, 업로드 크기 | 저장 형식 검사와 브라우저 자세 이동 결과 비교 | 4 |
| [seo-sitemap-feed](../../../scripts/test-seo-sitemap-feed.cjs) | 모듈+대역 | `generations.visibility`, `saved_poses.visibility` | 사이트맵 날짜와 공개 주소 존재 여부 비교 | 4 |
| [usage-history-api](../../../scripts/test-usage-history-api.cjs) | API+대역 | `user.id`, `(reason, ref)` | 생성과 사진 분석을 섞은 시간순 목록 비교 | 3 |
| [work-genre](../../../scripts/test-work-genre.cjs) | API+대역 | `generations.genre`, `generation_follows` | 공개할 때 장르 채우기·작가 선택, 따라 만들기 기록, 캐릭터 그림 공개 거절, 0034 적용 전 비교 | 5 |
| [service-survey](../../../scripts/test-service-survey.cjs) | API+대역 | `service_surveys` | 비회원, 잘못된 값, 하루 한도, 0035 적용 전 비교 | 4 |
| [shared-characters](../../../scripts/test-shared-characters.cjs) | 대역, 소스 검사 | `characters.visibility`, `character_saves` | 내 것이 아닌 ID만 조회, 0038 적용 전, 결과를 만든 회원 폴더에 저장, 공개 작품의 등장 캐릭터와 원작자, 소유자·경로 비노출 | 6 |
| [character-sharing-ui](../../../scripts/test-character-sharing-ui.cjs) | 브라우저, 가짜 응답 | 캐릭터 상세·모음, 작업실, 작품 상세 창 | 직접 체크해야 공유, 담기·빼기, 작업실 배정, 원작자 표시, 1280px와 390px | 1 |
| [drawing-styles](../../../scripts/test-drawing-styles.cjs) | API+대역 | `drawing_styles` | 잘못된 입력, 파일 되돌리기, 다른 탭의 변경, 0036 적용 전, 프롬프트와 이미지 순서, 공개 정보 | 8 |
| [i18n](../../../scripts/test-i18n.cjs) | 단위 | `lib/i18n` | 언어 고르기, 문장 찾기, en·ja 누락과 자리표시(약관·정책·결제 포함), 크레딧 단가 문장, 토스트 | 7 |

### AI 분석, 검색과 품질 (30개 파일)

| 파일 | 형식 | 다루는 변수 | 구성 | 건수 |
| --- | --- | --- | --- | ---: |
| [ai-call-tracking](../../../scripts/test-ai-call-tracking.cjs) | 모듈+대역 | AI 사용 기록 | 응답 사용량별 비용, 실패 기록, 저장 실패 비교 | 5 |
| [estimated-cost](../../../scripts/test-estimated-cost.cjs) | 순수 계산 | AI 비용 | 모델별 단가표로 계산한 금액 비교 | 4 |
| [evaluate-reference-pose-api](../../../scripts/test-evaluate-reference-pose-api.mjs) | 순수 계산 | 사진 자세 평가 | 카메라 각도 채점과 잘못된 응답 거절 | 3 |
| [evaluate-reference-pose](../../../scripts/test-evaluate-reference-pose.mjs) | 순수 계산 | 사진 자세 평가 | 관절 회전 오차와 중복·누락 답안 채점 | 3 |
| [landmark-candidate](../../../scripts/test-landmark-candidate.cjs) | 순수 계산 | 관절 후보 | 신뢰도 경계와 누락 관절 처리 비교 | 6 |
| [mediapipe-ultimate-pose](../../../scripts/test-mediapipe-ultimate-pose.cjs) | 순수 계산(실제 3D 모델) | 관절 변환 | 합성 좌표를 변환해 팔다리 방향 비교 | 5 |
| [photo-camera](../../../scripts/test-photo-camera.cjs) | 순수 계산 | 사진 카메라 | 사진 위치·각도를 작업실 화면에서 다시 계산 | 10 |
| [photo-pose-rag-route](../../../scripts/test-photo-pose-rag-route.cjs) | API+대역 | RAG 스위치, `corpus` | 스위치 끔·켬·오류·지연별 모델 요청 내용 비교 | 7 |
| [photo-scene](../../../scripts/test-photo-scene.cjs) | 순수 계산 | 사진 인물 배치 | 인원·깊이별 위치와 응답 형식 검사 | 6 |
| [pose-example-index](../../../scripts/test-pose-example-index.cjs) | API+대역, SQL 검사 | RAG 스위치, 색인 작업 `status`, `kind` | 중복·부적합·저장 실패별 유료 호출 횟수 비교 | 11 |
| [pose-example-seeds](../../../scripts/test-pose-example-seeds.cjs) | 순수 계산(실제 3D 모델) | `corpus` | 검수 예시마다 관절을 계산해 이름과 자세가 맞는지 확인 | 7 |
| [pose-seed-backfill](../../../scripts/test-pose-seed-backfill.mjs) | 순수 계산, 소스 검사 | `corpus` | 첫 실행과 재실행의 대상·비용 비교 | 3 |
| [pre-analysis](../../../scripts/test-pre-analysis.cjs) | 모듈+대역 | RAG 스위치 | 방향·각도 계산, 잘못된 답과 시간 초과 시 대체 처리 | 13 |
| [prompt-directives](../../../scripts/test-prompt-directives.cjs) | 순수 계산 | 생성 지시문 | 인원·구도·스타일별 문장 비교 | 6 |
| [provider-audit](../../../scripts/test-provider-audit.cjs) | 모듈+대역 | AI 사용 기록 | 저장 항목과 중복 통지 비교 | 2 |
| [provider-call-integration](../../../scripts/test-provider-call-integration.cjs) | 모듈+대역 | AI 요청 | 이미지 순서·모델 설정·재시도별 기록 비교 | 4 |
| [quality-eval-duo-style](../../../scripts/test-quality-eval-duo-style.cjs) | 합성 장면 실행 | 생성 품질 | 2인 구도와 스타일을 바꿔 지시문 변화 비교 | 5 |
| [quality-eval-factorial](../../../scripts/test-quality-eval-factorial.cjs) | 합성 장면 실행 | RAG 스위치 | 분석 방식 × 검색 스위치 조합별 요청 비교 | 3 |
| [quality-eval-photo-pose](../../../scripts/test-quality-eval-photo-pose.cjs) | 합성 자료 채점 | `corpus` | 검수 예시와 관찰 문장의 채택 결과 비교 | 3 |
| [quality-eval-suites](../../../scripts/test-quality-eval-suites.cjs) | 기록 대조, SQL 검사 | 평가 기준 | 평가표의 모델·버전·수치가 코드와 기록에 맞는지 비교 | 4 |
| [quality-matrix](../../../scripts/test-quality-matrix.cjs) | 기록 대조 | 평가 기준 | 평가표에 필요한 장면이 있는지 확인 | 1 |
| [r2-copy](../../../scripts/test-r2-copy.mjs) | 모듈+대역 | `copy_state` | 이전 도구의 개수·크기·해시·버전 비교(과거 작업용) | 7 |
| [rag-auto-index](../../../scripts/test-rag-auto-index.cjs) | API+대역, SQL 검사 | RAG 스위치, 색인 작업 `status`, `kind` | 중복·한도·오류·삭제별 유료 호출과 저장 결과 비교 | 21 |
| [rag-backfill](../../../scripts/test-rag-backfill.cjs) | 명령 실행, 모듈+대역 | `kind` | 예상 비용, 소유자 구분, 기록표가 없을 때 중단 확인 | 6 |
| [rag-logging](../../../scripts/test-rag-logging.cjs) | 합성 장면 실행 | RAG 스위치, `corpus` | 검색 결과별 로그와 실제 모델 입력 비교 | 20 |
| [reference-pose-few-shot](../../../scripts/test-reference-pose-few-shot.cjs) | 순수 계산(실제 3D 모델) | 사진 자세 예시 | 문서의 어깨 각도를 모델로 확인 | 1 |
| [reference-pose-guide](../../../scripts/test-reference-pose-guide.cjs) | 순수 계산(실제 3D 모델) | 사진 자세 안내문 | 예시 방향과 실제 관절 방향 비교 | 2 |
| [reference-pose-observation](../../../scripts/test-reference-pose-observation.mjs) | 순수 계산 | 관찰 형식 | 보이는 관절만 통과, 잘못된 형식 거절 | 2 |
| [reference-pose-route](../../../scripts/test-reference-pose-route.cjs) | API+대역 | `agreements.photo`, 사진 분석 | 관찰 1회 → 추정 1회 순서와 결과 형식 비교 | 1 |
| [visual-rag](../../../scripts/test-visual-rag.cjs) | 합성 장면 실행 | RAG 스위치, `corpus` | 검색 요약·순위와 스위치별 7개 장면 비교 | 3 |

### 작업실의 자세와 3D 조작 (21개 파일)

| 파일 | 형식 | 다루는 변수 | 구성 | 건수 |
| --- | --- | --- | --- | ---: |
| [axis-drag](../../../scripts/test-axis-drag.cjs) | 순수 계산 | 축 이동 | 마우스 광선과 축의 거리 계산 | 3 |
| [head-chain](../../../scripts/test-head-chain.cjs) | 순수 계산 | 목 관절 | 한도를 넘은 회전이 목으로 나뉘는 양 비교 | 11 |
| [pose-rig-schema](../../../scripts/test-pose-rig-schema.cjs) | 순수 계산 | 자세 저장 형식 | 새 형식·옛 형식·잘못된 값 읽기 | 3 |
| [reference-preview](../../../scripts/test-reference-preview.cjs) | 순수 계산 | 미리보기 | 높이 추정과 변경 감지 비교 | 2 |
| [rig-contact-geometry](../../../scripts/test-rig-contact-geometry.cjs) | 순수 계산 | 접촉 계산 | 교차·평행·겹침 거리 비교 | 5 |
| [runner-physics](../../../scripts/test-runner-physics.cjs) | 순수 계산 | 대기 게임 | 속도·프레임별 장애물 통과 여부 계산 | 3 |
| [two-bone-ik](../../../scripts/test-two-bone-ik.cjs) | 순수 계산 | 팔다리 계산 | 닿는 목표·먼 목표·잘못된 값 비교 | 5 |
| [ultimate-commands](../../../scripts/test-ultimate-commands.cjs) | 순수 계산(실제 3D 모델) | 자세 명령 | 크기·바닥·앉기 뒤 발 위치 비교 | 5 |
| [ultimate-duo-presets](../../../scripts/test-ultimate-duo-presets.cjs) | 순수 계산 | 2인 자세 | 모든 자세의 존재와 관절 범위 확인 | 2 |
| [ultimate-grounding](../../../scripts/test-ultimate-grounding.cjs) | 순수 계산, 소스 검사 | 바닥 맞춤 | 자세를 반복 변경한 뒤 높이 오차 비교 | 3 |
| [ultimate-joint-segments](../../../scripts/test-ultimate-joint-segments.cjs) | 순수 계산(실제 3D 모델) | 관절 목록 | 관절 54개를 하나씩 움직여 보이는 부위 확인 | 7 |
| [ultimate-limb-ik](../../../scripts/test-ultimate-limb-ik.cjs) | 순수 계산(실제 3D 모델) | 팔다리 끌기 | 만든 목표에 다시 닿는지, 한도와 방향 비교 | 12 |
| [ultimate-limits](../../../scripts/test-ultimate-limits.cjs) | 순수 계산 | 관절 한도 | 모든 관절의 범위와 제한 결과 확인 | 3 |
| [ultimate-presets](../../../scripts/test-ultimate-presets.cjs) | 순수 계산 | 기본 자세 | 존재·중복·범위와 복사본 독립 확인 | 3 |
| [ultimate-rig-data-map](../../../scripts/test-ultimate-rig-data-map.cjs) | 순수 계산(실제 3D 모델) | 사진 → 자세 변환 | 각 값이 실제로 움직이는 방향과 왕복 오차 비교 | 9 |
| [ultimate-rig-ik](../../../scripts/test-ultimate-rig-ik.cjs) | 순수 계산(실제 3D 모델) | 관절 계산 | 손발별 목표 도달과 다른 인물 불변 확인 | 6 |
| [ultimate-rig-pins](../../../scripts/test-ultimate-rig-pins.cjs) | 순수 계산(실제 3D 모델) | 손발 고정 | 몸을 움직인 뒤 고정점 오차 비교 | 5 |
| [ultimate-rig-tools](../../../scripts/test-ultimate-rig-tools.cjs) | 순수 계산(실제 3D 모델) | 패널 도구 | 좌우 반전·복사·초기화·손 모양 결과 비교 | 8 |
| [ultimate-rig](../../../scripts/test-ultimate-rig.mjs) | 순수 계산(실제 3D 모델) | 자세 저장 형식 | 저장 후 다시 읽기, 잘못된 관절 거절 | 4 |
| [undo-history](../../../scripts/test-undo-history.cjs) | 순수 계산 | 되돌리기 | 편집·취소·다시 실행 순서와 80단계 제한 확인 | 2 |
| [workshop-tabs](../../../scripts/test-workshop-tabs.cjs) | 순수 계산 | 스타일, 자세 카드 | 스타일별 지시문, 저장 형식, 자세 윤곽 비교 | 5 |

### 화면, 문구와 운영 (7개 파일)

| 파일 | 형식 | 다루는 변수 | 구성 | 건수 |
| --- | --- | --- | --- | ---: |
| [cloudflare-env-guard](../../../scripts/test-cloudflare-env-guard.cjs) | 순수 계산 | 배포 비밀값 | 배포 파일에 비밀값이 남아 있으면 거절 | 1 |
| [design-system](../../../scripts/test-design-system.cjs) | 소스 검사 | 디자인 규칙 | 토큰이 DESIGN.md와 같은지, 화면에 직접 색이 없는지, 버튼이 공통 컴포넌트인지, 모서리·대비·글꼴 기준을 지키는지 확인 | 21 |
| [friendly-error](../../../scripts/test-friendly-error.cjs) | 순수 계산 | 안내 문구 | 오류 코드별 문구와 내부 메시지 미노출 확인 | 7 |
| [sentry-browser](../../../scripts/test-sentry-browser.cjs) | 실제 SDK+메모리 전송 | `analytics_consent` | 동의 전·후·철회별 전송 건수 비교 | 2 |
| [sentry-failures](../../../scripts/test-sentry-failures.cjs) | 소스 검사, 모듈+대역 | 오류 목록 | 돈·작업 경로의 실패가 보고 목록에 있는지 확인 | 3 |
| [sentry-reporting](../../../scripts/test-sentry-reporting.cjs) | 순수 계산 | 오류 보고 내용 | 허용 항목만 남는지, 걸러내기 실패 시 버리는지 비교 | 11 |
| [sentry-worker](../../../scripts/test-sentry-worker.cjs) | 실제 SDK+메모리 전송 | 오류 보고 스위치 | 끔·켬별 전송 건수와 내용 비교 | 2 |

### 브라우저 (20개 파일)

| 파일 | 형식 | 다루는 변수 | 구성 | 건수 |
| --- | --- | --- | --- | ---: |
| [character-funnel-ui](../../../scripts/test-character-funnel-ui.cjs) | 브라우저 | 캐릭터 만들기 입력, `retryRemaining` | 세션과 API 응답을 가짜로 두고 새로 만들기 5단계, 가져오기, 비로그인을 세 화면 폭에서 끝까지 조작 | 1 |
| [design-system-ui](../../../scripts/test-design-system-ui.cjs) | 브라우저 | 디자인 규칙 | 로그인·홈·작업실에서 실제 적용된 모양 비교 | 1 |
| [extra-prompt-ui](../../../scripts/test-extra-prompt-ui.cjs) | 브라우저 | 추가 지시 길이·공개 여부 | 홈 상세에서 접기·펼치기·복사와 버튼 위치 비교 | 1 |
| [generation-drawer-ui](../../../scripts/test-generation-drawer-ui.cjs) | 브라우저 | 생성 패널 | 열기·스크롤 때 버튼과 입력 칸 위치 비교. 생성은 누르지 않음 | 1 |
| [gizmo-modes-ui](../../../scripts/test-gizmo-modes-ui.cjs) | 브라우저 | 조작 모드 | Q·W·E 전환, 설명, 끌기 뒤 관절 값 비교 | 1 |
| [guest-editor](../../../scripts/test-guest-editor.cjs) | 브라우저 | `user.id` | 비로그인 장면이 새로고침 뒤 남고 사진 API는 401인지 확인 | 1 |
| [head-chain-ui](../../../scripts/test-head-chain-ui.cjs) | 브라우저 | 목 관절 | 머리 고리를 한도 너머로 끌고 목 값 비교 | 1 |
| [joint-overlay-ui](../../../scripts/test-joint-overlay-ui.cjs) | 브라우저 | 관절 표시 | 점과 뼈 선의 위치·선택 비교 | 1 |
| [rating-popup-ui](../../../scripts/test-rating-popup-ui.cjs) | 브라우저, 만든 세션 | 작업실 평가 창 | 묻기·이유·닫기·툴바에서 누르기, 저장 요청 비교 | 1 |
| [plain-names-ui](../../../scripts/test-plain-names-ui.cjs) | 브라우저 | 메뉴 설명과 작업실 첫 방문 안내 | PC 툴팁, 휴대폰 메뉴 글, 안내 3단계와 한 번만 보이기 비교 | 1 |
| [home-sort-ui](../../../scripts/test-home-sort-ui.cjs) | 브라우저, 만든 세션 | 홈 정렬·기간·장르 | 주소와 요청 비교, 새로고침 뒤 유지, 빈 장르, 390px 가로 넘침 | 1 |
| [make-from-work-ui](../../../scripts/test-make-from-work-ui.cjs) | 브라우저, 만든 세션 | 바로 만들기 창과 생성 요청 | 캐릭터 바꾸기, 요청 1건의 설정·출처, 비회원·횟수 0·주소만으로 들어온 경우 | 1 |
| [service-survey-ui](../../../scripts/test-service-survey-ui.cjs) | 브라우저, 만든 세션 | 만족도 조사 카드 | 낮은 점수 이유, 높은 점수 바로 저장, 닫기, 프로필 메뉴에서 열기 | 1 |
| [drawing-styles-ui](../../../scripts/test-drawing-styles-ui.cjs) | 브라우저, 만든 세션 | 내 그림체 | 만들기·관리·지우기, 작업실과 캐릭터 만들기에서 고르기, 적용 전·비회원 안내 | 1 |
| [character-pictures-ui](../../../scripts/test-character-pictures-ui.cjs) | 브라우저, 만든 세션 | 캐릭터 상세 | 캐릭터가 나온 작품과 AI로 만든 캐릭터 그림이 따로 보이는지, 없을 때 숨김, PC와 390px 폭 | 3 |
| [language-ui](../../../scripts/test-language-ui.cjs) | 브라우저, 만든 세션 | 화면 언어 | 브라우저 언어로 첫 표시, 바꿔도 고른 값 유지, 계정 저장, 새로고침 뒤 유지, 남은 한국어 없음(약관·정책·요금제·결제 확인창·동의 화면 포함), 여러 브라우저 언어의 감지, 390px 폭. 내 작품·마이페이지·결제 복귀 화면은 만든 세션으로 열 수 없어 빠져 있다 | 1 |
| [panel-width-ui](../../../scripts/test-panel-width-ui.cjs) | 브라우저 | 작업실 패널 너비 | 끌기·한계·키보드·두 번 누르기·새로고침 뒤 너비 비교 | 1 |
| [pose-control-panel](../../../scripts/test-pose-control-panel.cjs) | 브라우저 | 작업실 패널 | 탭·자세 카드·조절·인원 한도 조작 | 1 |
| [pose-ik-pins-ui](../../../scripts/test-pose-ik-pins-ui.cjs) | 브라우저 | 손발 고정 | 끌기·고정·되돌리기 뒤 자세 비교 | 1 |
| [ultimate-handle-ui](../../../scripts/test-ultimate-handle-ui.cjs) | 브라우저 | 관절 손잡이 | 손잡이를 끌고 관절 값 비교 | 1 |
| [ultimate-pose-storage](../../../scripts/test-ultimate-pose-storage.cjs) | 브라우저 | 자세 저장 | 브라우저에 저장된 자세를 다시 읽은 값 비교 | 1 |

## `npm test` 밖에서 실행하는 검사

| 파일 | 형식 | 다루는 변수 | 구성 |
| --- | --- | --- | --- |
| [sprint-privacy-db](../../../scripts/sprint-privacy-db.cjs) | 격리 DB | `user.id`, 시간당 `created_at`, `characters.owner`, `generations.owner`, `corpus` | DB-01 역할 권한, LIMIT-01 동시 제출과 한도, OWN-01 타인 거부, RAG-01 공개 전환별 검색 |
| [sprint-verify-db](../../../scripts/sprint-verify-db.cjs) | 격리 DB | 아래 표의 **자동** SQL | SQL을 차례로 적용하고 검증 SQL이 `VERIFY_OK`를 내는지 확인 |
| [e2e-sentry-smoke](../../../scripts/e2e-sentry-smoke.cjs) | 브라우저 + 로컬 Worker | 오류 보고 | 빌드한 앱의 오류를 로컬 수집기로 받아 확인 |
| [e2e-workshop-rig-loading](../../../scripts/e2e-workshop-rig-loading.cjs) | 브라우저 | 작업실 모델 로딩 | 모델을 늦게 불러오는 동안의 캡처 보호 확인 |

### 검증 SQL (`supabase/bootstrap/*_verify.sql`, 29개)

가짜 행을 넣고 함수를 호출해 값을 비교한 뒤 모두 되돌린다. **자동**은 `sprint-verify-db`가 실행하고 나머지는 검사 DB에서 직접 실행한다.

| 번호 | 다루는 변수 | 실행 |
| --- | --- | --- |
| 0001 | `characters.owner`, 진행 중 `status`, 회원별 접근 | 수동 |
| 0002 | 진행 중 `status`, `idempotency_key`, `character_snapshot`, `root_id`, 시간당 `created_at` | 수동 |
| 0003 | 시간당 `created_at` | 수동 |
| 0004 | `plan_id`, `balance`, `(reason, ref)`. 무료 충전 규칙은 0005로 대체됨 | 수동 |
| 0005 | `daily_free_credits` | 수동 |
| 0006 | `payment_orders.status`, `payment_key` | 수동 |
| 0007 | `current_period_end`, `balance`, `payment_orders.status` | 수동 |
| 0008 | `withdrawn_accounts`, `former_user_id` | 수동 |
| 0009 | 사진 분석 사용량 | 수동 |
| 0010 | 생성 비용 | 자동 |
| 0011 | `generations.visibility`, `saved_poses.visibility`, `*_likes` | 수동 |
| 0012 | `nickname` | 수동 |
| 0013 | `corpus` | 수동 |
| 0014 | 작가 작품 페이지 | 수동 |
| 0015 | `withdrawn_accounts`, `run_after` | 자동 |
| 0016 | `copy_state`, 비공개 이미지 `owner` | 자동 |
| 0017 | AI 사용 기록 | 수동 |
| 0018 | 작품 제목 | 수동 |
| 0019, 0020 | 색인 작업 `status`, `kind`, `corpus` | 수동 |
| 0021 | `rating` | 수동 |
| 0022 | `(reason, ref)`, `generation_order_id`, `generations.status`, 회수 `updated_at` | 자동 |
| 0023 | `job_outbox.status`, `execution_id`, `execution_stage`, `execution_result_path` | 자동 |
| 0025 | `amount`, 주문 `version` | 자동 |
| 0026 | `withdrawn_accounts`, `former_user_id` | 자동 |
| 0027 | `payment_orders.status`, `fail_code`, `payapp_notices` | 자동 |
| 0028 | `saved_poses.visibility`, `result_generation_id`, 저장 자세·모음·좋아요의 테이블 권한 | 자동 |
| 0029 | 지운 열과 함수가 없는지, 무료 차감·반환, 다시 만들기, 배달 실패 통지 | 자동 |
| 0030 | `visual_index_jobs.source_revision`이 없는지, 색인 저장 함수의 권한 | 직접 |
| 0036 | `drawing_styles` 개수·그림·권한, 파일 정리 | 자동 |
| 0037 | `generations.kind`와 `visibility`, 저장 자세에 붙인 캐릭터 그림 | 자동 |
| 0038 | `characters.visibility`, `character_saves`, 공유 중지·삭제·탈퇴·전체 파기 뒤의 캐릭터와 작품 | 자동 |

## 실행 방법

```sh
npm run dev                         # 브라우저 테스트용. 다른 터미널에서 켜 둔다
npm test                            # 전체
node --test scripts/test-이름.cjs    # 하나만

# 격리 DB. PGLITE는 @electric-sql/pglite 0.6.2를 설치한 임시 폴더
SPRINT_PGLITE_DIR="$PGLITE" SPRINT_MODE=accept node --test scripts/test-sprint-independent-*.cjs
NODE_PATH="$PGLITE/node_modules" node scripts/sprint-privacy-db.cjs
NODE_PATH="$PGLITE/node_modules" node scripts/sprint-verify-db.cjs
```

격리 DB 검사가 출력 없이 멈추면 SQL 실패가 아니라 Node의 준비 단계가 멈춘 것일 수 있다. `node --liftoff-only --v8-pool-size=0`으로 다시 실행한다.

## 새 테스트를 더할 때

1. [조건 문서](test-conditions.md)에서 행동이 읽고 바꾸는 변수와 재사용 패턴을 찾는다. 없으면 먼저 추가한다.
2. 읽는 변수마다 거절 사례를, 바꾸는 변수마다 전후 값을 확인한다. 엮인 변수도 함께 본다.
3. DB가 판단하는 규칙은 검증 SQL에, 응답과 호출 횟수는 API 테스트에 쓴다.
4. 새 회원 API는 [권한표](../../../scripts/sprint-privacy-routes.json)와 [소유권 검사](../../../scripts/test-sprint-privacy-ownership.cjs)에 더한다.
5. 파일을 추가하면 이 목록에도 넣는다.
