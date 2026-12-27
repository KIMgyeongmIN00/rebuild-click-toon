루트: [../AGENTS.md](../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# scripts/ — 테스트 · 운영 스크립트 · 배포

## 하위 문서
- [fixtures/](./fixtures/AGENTS.md) — 오프라인 테스트 입력과 평가 조건
- [pose-dataset/AGENTS.md](./pose-dataset/AGENTS.md) — 포즈 데이터셋 생성·검사
- [pre-analysis-ab/AGENTS.md](./pre-analysis-ab/AGENTS.md) — 생성 전 분석 모드(off·facing·full) A/B 실험: 작업실 캡처, 유료 실행·기록, 집계

## 테스트 (`test-*.cjs`, `test-*.mjs`)
- `npm test` 전체, 하나만 `node --test scripts/test-<이름>.cjs`. 브라우저 테스트는 실행 중인 로컬 앱이 필요하므로 전체 테스트 전에 별도 터미널에서 `npm run dev`로 `localhost:1059`를 준비한다.
- `typescript.transpileModule`로 `.ts`를 require하고 실제 모듈을 불러 단언. `@/lib/...` 외부 의존은 스텁.
- 테스트할 변수와 행동은 [변수로 보는 테스트 조건](../docs/rebuild/common/test-conditions.md)에서 찾고, 파일을 더하거나 빼면 [테스트 목록](../docs/rebuild/common/test-catalog.md)도 고친다.
- 동작을 바꾸면 같은 커밋에서 테스트도. 실제 외부 API(OpenAI, PayApp, QStash) 호출 테스트는 만들지 않는다.
- `quality-eval-harness.cjs`는 합성 장면을 실행한다. 모드·검색·모델을 바꾸면 `test-quality-eval-*.cjs`와 평가표를 함께 확인한다.
- `sentry-test-kit.cjs`는 오류 보고 테스트의 합성 입력과 메모리 전송기를 준비한다.
- SQL 검증은 `supabase/bootstrap/*_verify.sql` 방식으로 한다.
- 이미지 저장소 테스트는 Supabase Storage를 흉내 내지 않는다. 인메모리 R2·`image_object_map` 가짜(`fake-image-store.cjs`, `test-` 접두사가 없어 `npm test`에 안 잡힘)를 쓰고, `test-no-supabase-storage.cjs`가 정적으로 Storage 호출을 막는다.

## 운영 스크립트
| 파일 | 하는 일 | 주의 |
| --- | --- | --- |
| `cloudflare-env-guard.cjs` | 빌드 env 정리·배포 전 검사 | `cf:build`/`cf:deploy`가 실행 |
| `set-payapp-secrets.sh` | PayApp 값을 Worker secret으로 | **사용자 확인 후**, 값 출력 금지 |
| `qstash-schedules.mjs` | 기본은 10분 주기 회수, `--publish`는 별도 5분 주기 발행(무료 요금제 하루 1,000건 한도, 생성 메시지 포함) | `--dry-run`은 로컬 미리보기. 등록은 외부 변경으로 사용자 확인 |
| `perf-home-feed.cjs` | 합성 피드 집계와 모델 로딩 측정 | 격리 서버 사용. `--only summary`로 요약 |
| `e2e-sentry-smoke.cjs` | 빌드된 Worker와 브라우저 검증 | 루프백 전용 설정으로만 실행. [재현](../docs/rebuild/common/sprint-A.md) |
| `diagnose-generation.mjs` | 멈춘·실패한 생성 진단(운영 DB + QStash 로그, 판정과 다음 할 일) | 읽기 전용. 메인 체크아웃에서 `.env.rebuild.input` 필요. 런북 `docs/rebuild/features/generation/incidents/runbook-generation-stuck.md` |
| `backfill-visual-embeddings.mjs` | 공개 → 등록 자산 → 비공개 순서로 임베딩 백필. `--plan`은 비용만 집계, `--apply`는 예산 장부 기록 및 모델 호출 | 사용자 승인 및 $10 상한. 유료 호출 전에 `ai_call_events`를 확인하고 비전 분석과 임베딩 사용량을 같은 추적 ID로 저장. 유료 이미지 생성 없음. 분석 지시문·요청은 자동 색인과 같은 `lib/rag/geometry-analysis.ts`를 쓴다 |
| `backfill-pose-example-seeds.mjs` | 사진 포즈 검수 예시(`lib/pose/pose-example-seeds.ts`) 벡터 저장. `--plan`은 저장분과 비교해 새로·바뀐 시드와 비용만 출력, `--apply`는 임베딩·저장·빠진 시드 비활성화 | 0020 적용 후 사용자 승인. 유료 임베딩(약 50건, $0.001 미만, $0.05 상한)·운영 쓰기. `ai_call_events` 확인 후 같은 추적 ID로 기록 |
| `copy-image-storage-r2.mjs` | **기록용 일회성 이전 도구.** Supabase Storage 5개 버킷을 R2로 복사(대조·해시·크기 검증·매핑). 앱은 이제 Supabase Storage를 쓰지 않으며 이 스크립트만 원본을 읽는다 | Supabase 원본을 지운 뒤에는 실행 불가. 다시 쓰기 전에 사용자 확인 |
| `evaluate-reference-pose.mjs` | 사진→포즈 평가 | 유료 API 가능 |
| `compute-ground.ts`, `inspect-rig.ts`, `generate-favicon.mjs`, `browser-launch.cjs` | 개발 도구 | — |
| `perf-lighthouse.cjs` | 익명 로컬 Lighthouse 반복 측정 및 원시 결과 기록 | 격리된 로컬 서버와 이미 설치된 Lighthouse·Chrome 필요. `--help` 참고. 서버 측 외부 요청은 별도 차단 |
| `perf-layout-shift.cjs`, `perf-workshop-input.cjs` | 홈 화면 밀림(CLS)과 움직인 요소, 작업실 진입·첫 조작 지연 반복 측정 | 격리된 로컬 서버만. [방법과 기준값](../docs/rebuild/common/sprint-perf-baseline.md) |
| `perf-workshop-models.cjs` | 익명 작업실 모델 요청·캔버스 표시 반복 측정 | 로컬 서버만 허용. 캐시 없는 브라우저 맥락, 제한 없는 CPU·네트워크. 캔버스 표시는 모델·조작 준비 보장이 아님. 서버 측 외부 요청 별도 차단 |
| `e2e-qstash-local.cjs` | 로컬 QStash 개발 서버로 재시도 간격·DLQ·실패 콜백·미발행 복구 검증 | `npm test`에 포함되지 않는다. [재현](../docs/rebuild/common/2026-12-27-qstash-recovery-check.md#다시-실행) |
| `e2e-workshop-rig-loading.cjs` | 작업실 리그 지연 로딩·캡처 보호 브라우저 검증(Playwright) | `npm test`에 포함되지 않는다. 격리된 로컬 프로덕션 서버를 먼저 띄우고 `TEST_BASE_URL`로 지정해 `node scripts/e2e-workshop-rig-loading.cjs` |

## 배포 (요청받았을 때만)
1. `wrangler.jsonc` `vars`의 `NEXT_PUBLIC_*`와 `APP_URL`을 환경 변수로 export한 셸에서 `npm run cf:build`. 그냥 실행하면 `.env.local`의 로컬 값(분석 꺼짐)이 브라우저 코드에 들어간다. 로그에서 **`OpenNext build complete`**와 **`Source maps: uploaded to Sentry`** 확인.
2. `npm run cf:deploy` — `.open-next`를 재사용하므로 1을 건너뛰면 옛 코드가 나간다.
   - 에이전트 셸에는 Cloudflare 인증이 없다. 토큰은 메인 체크아웃(`~/Desktop/personal/rebuild-click-toon/.env.rebuild.input`)의 `REBUILD_CLOUDFLARE_ACCOUNT_API_TOKEN`·`REBUILD_CLOUDFLARE_ACCOUNT_ID`에 있다. 값은 출력하지 말고 명령에서만 `CLOUDFLARE_API_TOKEN`·`CLOUDFLARE_ACCOUNT_ID`로 넘긴다: `set -a; . <(grep -E '^REBUILD_CLOUDFLARE_ACCOUNT_(API_TOKEN|ID)=' <그 파일>); set +a; CLOUDFLARE_API_TOKEN=$REBUILD_CLOUDFLARE_ACCOUNT_API_TOKEN CLOUDFLARE_ACCOUNT_ID=$REBUILD_CLOUDFLARE_ACCOUNT_ID npm run cf:deploy`. 배포를 요청받으면 사용자에게 토큰을 다시 묻지 않고 이렇게 진행한다.
3. 주요 경로(`/`, `/workshop`, `/pricing`, 바뀐 경로) 200 확인. 정적 파일 404는 잠시 캐시일 수 있어 재확인.
4. 버전 ID 보고.

### 운영 설정의 기준 (`wrangler.jsonc`)

- `main`은 `worker.ts`이고 빌드된 OpenNext 핸들러를 감싼다. 오류 보고는 [브라우저 빌드 설정과 Worker 설정](../lib/observability/AGENTS.md)을 따로 쓴다. Worker는 `vars`의 `SENTRY_ENABLED`·`SENTRY_ENVIRONMENT`와 secret `SENTRY_DSN`, 브라우저는 빌드 PC의 `.env.production.local`(`NEXT_PUBLIC_SENTRY_*`)이 있어야 켜진다. 소스맵 업로드에는 `.env.sentry-build-plugin`의 `SENTRY_AUTH_TOKEN`·`SENTRY_ORG`·`SENTRY_PROJECT`가 필요하다. 없으면 업로드만 건너뛴다.
- `GENERATION_EXECUTION_LEASE`·`GENERATION_OUTBOX_PUBLISH`는 켜져 있다. 배포 전에 0022·0023을 적용하고 배포 직후 발행 스케줄을 등록한다. [전환 순서](../docs/rebuild/common/2026-12-27-qstash-recovery-check.md#운영-전환-순서)
- 배포는 `vars`를 파일 내용으로 **통째로 덮어쓴다**(시크릿은 유지). 대시보드에서 일반 변수를 따로 넣지 말고 파일에 적는다.
- 일반값은 파일 `vars`: `APP_URL`, `PAYAPP_OPEN=all`(결제 전체 공개), 분석(`NEXT_PUBLIC_ANALYTICS_*`, Mixpanel), `PRE_ANALYSIS_MODE=full`, `PRE_ANALYSIS_RAG`, `GENERATION_RAG`, `PHOTO_POSE_RAG`, `RAG_AUTO_INDEX`, `RAG_AUTO_INDEX_DAILY_LIMIT`(5), 생성 실행 큐 `GENERATION_EXECUTION_LEASE`·`GENERATION_OUTBOX_PUBLISH`(DB에 0022·0023이 있어야 한다. 없으면 생성이 모두 실패한다). 모델 ID(`OPENAI_*_MODEL`)는 지정하지 않고 `lib/providers/models.ts` 기본값을 쓴다.
- 비밀값은 `wrangler secret`: OpenAI·Supabase 서비스·QStash 키, PayApp 키와 `PAYAPP_TESTERS`, `ADMIN_DEMO_SECRET`, `SENTRY_DSN`. 레포·문서에 값을 쓰지 않는다.
- `NEXT_PUBLIC_*`는 빌드 때 `.env.local`에서 코드에 박힌다(빌드한 PC의 값이 운영 값).
- 이 파일에 변수를 더하거나 빼면 같은 커밋에서 이 목록도 고친다.

격리 SQL 검사 `sprint-verify-db.cjs`는 메모리 PGlite에서 실행한다. 피드 테이블과 Supabase 기본 권한은 `isolated-feed-schema.cjs`가 실제 SQL로 준비한다. 의존성 경로와 검증 범위는 [통합 검수 안내](../docs/rebuild/common/sprint-review.md)를 따른다.
