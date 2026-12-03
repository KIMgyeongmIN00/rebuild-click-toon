# AI 생성 검증 기록 — 2026-11-10

기록 시간대: Asia/Seoul. 대상: 리빌드 프로젝트. 테스트 키: Discord 클릭툰 `#비번` 채널에서 개발·운영으로 표시된 최신 키. 키 원문은 기록하지 않는다.

입력 출처는 텍스트 스모크 요청과 저장소의 데모 캐릭터 선화다. 호출 수치·응답 바이트와 반환 이미지를 비교했으며, 시각 품질 평가는 육안 관찰이다.

## 범위 및 결론

- 제공사 직접 호출: 개발·운영 키 각각 OpenAI와 Gemini 모두 HTTP 200, 이미지 반환 성공. 아래는 서비스 전체 경로 성공을 의미하지 않는다.
- 서비스 코드의 `generateConcept` 어댑터를 개발 키와 저장소의 `public/demo/char-ref.png`로 직접 실행: 양사 성공, 결과 파일 보관 및 육안 비교.
- 관련 자동 테스트: 41개 통과. 모의 객체와 정적 검증을 포함하며 실제 작업 큐·DB 상태 전이 검증과 다르다.
- 리빌드 Supabase 실제 스키마는 읽기 전용으로 확인. 실제 DB 행 생성·처리·완료 상태 전이 및 결과 Storage 저장은 검증하지 않았다.
- Trigger.dev 운영 환경에는 확인 시점에 배포된 작업자 버전이 없었다. 실제 운영 서비스 E2E, 재시도, 2인 합성, 포즈 일치도 및 이미지에서 3D 포즈 추정은 미검증이다.
- 요청에 따라 Trigger.dev 리빌드 프로젝트의 dev/prod에서 `OPENAI_API_KEY`, `GOOGLE_GEMINI_API_KEY`를 해당 환경의 Discord 최신 키로 각각 업데이트했고 네 요청 모두 HTTP 200 / success를 받았다. 비밀 값은 마스킹되어 재조회 비교 및 작업자 런타임 적용은 검증하지 못했다. 다른 환경변수와 배포는 변경하지 않았다.

## 직접 API 이미지 생성 스모크 테스트

입력: 아이보리 배경의 라벤더 원 생성. OpenAI `gpt-image-2`, 1024×1024, low; Gemini `gemini-3.1-flash-image-preview`, 이미지 출력. 이는 캐릭터·포즈 품질 테스트가 아니다. 결과 이미지 바이트는 최초 스모크에서 저장하지 않았으므로 해시만 남아 있고 원본 복원은 불가능하다.

| 환경 | 제공사 | HTTP | 소요 ms | 입력 토큰 | 출력 토큰 | 결과 바이트 | SHA-256 |
|---|---|---:|---:|---:|---:|---:|---|
| dev | OpenAI | 200 | 8,772 | 14 텍스트 | 196 이미지 | 791,980 | `dcf46f91dfa56493c362f4205da589735725d2aae9d30a87abfbd1466c8370c2` |
| prod | OpenAI | 200 | 11,723 | 14 텍스트 | 196 이미지 | 807,853 | `0fc2ab26791d47f0f2d0d120651ba56a0e19746f16dd404e34329e0c8b60af58` |
| dev | Gemini | 200 | 10,097 | 9 | candidates 1,416, 이 중 이미지 1,120 | 574,522 | `71f2c04b36ba9b92ddcfda7bb2db73e1247026443e95c992c7a7f58e1735181e` |
| prod | Gemini | 200 | 10,307 | 9 | candidates 1,472, 이 중 이미지 1,120 | 663,145 | `387c42e89cd34dee29b7561124e137d85de5c31288daef651837463601e255b0` |

OpenAI request ID: dev `req_e6cd2142000d471ca23e6093af32bb95`, prod `req_854fa778465b4eb9ac002643e3ee3d40`. Gemini request ID는 응답 헤더에서 확인되지 않음. 응답 전체 및 스모크 이미지 원본은 저장하지 않았으므로 완전한 원시 로그라고 볼 수 없다.

## 실제 어댑터 컨셉 생성과 육안 평가

입력은 저장소에 포함된 흑백 선화 캐릭터 1명, 빈 캐릭터 메타데이터, 3:4 출력 요청. `lib/providers`의 실 구현을 개발용 키로 실행했다. 이 요청들의 제공사 원시 usage, request ID 및 실제 청구 금액은 어댑터에서 반환하지 않아 수집하지 못했다.

| 모델 | 결과 | 소요 | MIME / 바이트 | 결과 파일 | SHA-256 |
|---|---|---:|---|---|---|
| OpenAI gpt-image-2 | 성공 | 59,113ms | PNG / 1,268,885 | [openai-concept.png](openai-concept.png) | `a0f8d4be306f610d4546e9f0b01079b933a0e3fe924a4cc6c55e3763611d45c1` |
| Gemini 3.1 Flash Image Preview | 성공 | 13,734ms | JPEG / 380,810 | [google-concept.jpg](google-concept.jpg) | `28d0c0d3a26c26bb5f091193c8f59b2c02ebe069e25daafaa8a1fbcc3a2dd1b3` |

육안 관찰: 두 결과 모두 정면 전신, 긴 머리, 넥타이, 재킷과 치마 및 T 포즈를 대체로 유지했다. OpenAI는 흰 의상과 무채색 선화에 가까운 표현을 유지했다. Gemini는 금발·남색 의상과 재킷 문장을 새로 추가했다. 원본이 흑백이라 색 자체에는 정답이 없지만 임의 문양 추가는 정체성 보존 요구에 대한 리스크다. 표본이 각 1장이라 모델 간 우열이나 서비스 품질을 일반화할 수 없다.

## 비용 기록

실제 청구서·잔액 변동은 조회하지 못했으며 아래는 공개 단가로 산출한 부분 추정치다. 세금·할인·계정별 계약·추가 토큰은 반영하지 않았다.

- OpenAI 스모크 각 1건: 텍스트 14 × $2.50/100만 + 이미지 출력 196 × $15/100만 = **약 $0.002975**, 두 건 약 $0.00595. [OpenAI 공식 단가](https://developers.openai.com/api/docs/pricing)
- Gemini 스모크 각 1건: 입력 9 × $0.50/100만 + 이미지 출력 1,120 × $60/100만 = **최소 약 $0.0672045**. 후보 토큰과 이미지 토큰의 차이에 대한 청구 내역을 확인하지 못해 총액이 아니다. [Gemini 공식 단가](https://ai.google.dev/gemini-api/docs/pricing/)
- 컨셉 생성 두 건은 usage가 수집되지 않아 비용 미확인. 전체 테스트 실제 비용도 미확인이다. 청구 대시보드에서 시간과 모델 기준으로 대조해야 한다.
- 현재 어댑터 결과 타입에는 usage·요청 ID·단가·비용이 없고, 작업 완료 DB에도 이 항목들이 보이지 않아 요청 단위 비용 감사가 불가능하다. 비용 수집 및 보관 구현이 별도로 필요하다.

## 상태 및 스키마

- 실제 `generations` 테이블: `id`, `owner`, `provider`, `kind`, `status`, `model`, `prompt`, `pose` JSONB, `figure_layout` JSONB, `result_path`, `render_path`, `error_message`, `attempts`, `input_snapshot_required` 등 확인.
- DB 제약: generation status `queued`, `processing`, `done`, `failed`; kind `pose`, `concept`; provider `google`, `openai`. outbox status `pending`, `sent`, `failed`.
- 실제 스키마상 `generation_characters` 및 `job_outbox` 존재. 구조 조회만 했고 RLS를 통한 실계정 쓰기·읽기나 callback·저장 상태 일관성은 확인하지 않았다.
- 실행 명령: `node --test scripts/test-generation-snapshot.cjs scripts/test-beta-quota.cjs scripts/test-quality-retry-api.cjs scripts/test-reaper-timeout.cjs scripts/test-generation-resource-security.cjs scripts/test-pose-rig-schema.cjs scripts/test-legacy-enqueue-migration.cjs scripts/test-generation-slot-migration.cjs` — **41 pass, 0 fail**.
- 검증 범위: 인증/소유권, 중복·동시 요청, 시간당 제한, 재시도, 리퍼, 스냅샷 및 리그 스키마. 자동 테스트 성공은 실 DB 상태 전이 성공의 증거가 아니다.

## 남은 검증과 운영 위험

1. Trigger.dev 운영 작업자가 없는 상태와 대기 작업을 먼저 확인하고 배포 시 기존 대기 작업 실행 여부를 통제할 것. 이후 테스트 전용 계정으로 `queued → processing → done/failed`, 콜백 서명, Storage 결과, 클라이언트 갱신을 추적할 것.
2. 신규 리그 캔버스 실제 렌더와 캐릭터 레퍼런스 1인·2인, 정체성/포즈/손발/가림/배경/스타일 및 실패·재시도·동시성 사례를 반복 측정할 것.
3. 이미지 업로드를 통한 3D 포즈 추정은 별개 기능이므로 정확도·동의·원본 삭제·저장 동작을 검증할 것.
4. 요청별 모델 버전, 환경, 생성 ID, request ID, 시각, 지연, 토큰, 단가 버전, 추정/실청구 비용, 오류 분류를 비밀·개인정보 없이 영속 기록할 것. 제공사 usage와 비용을 버리지 않도록 어댑터·작업자·DB의 계약을 확장해야 한다.
5. 최신 Discord dev 키와 로컬 `.env.local` / 기존 `.env.rebuild.input` 개발 키는 일치하지 않았다. 로컬 실행이 최신 키를 사용한다고 가정하지 말 것.
6. API 키와 다른 계정 비밀번호가 채팅 채널에 게시되어 있다. 접근 권한을 점검하고 비밀 관리소 이전 및 키·비밀번호 교체를 검토할 것.
