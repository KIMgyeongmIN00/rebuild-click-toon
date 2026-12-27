루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# lib/observability/ — 오류 수집 (Sentry)

스위치·DSN·환경 이름이 모두 맞아야 켜진다. 다음 배포부터 Worker와 브라우저 모두 켠다(2026-12-27 결정). 브라우저 전송 기준은 통계와 같다(`analyticsConsented`): 국내는 처리방침 고지 뒤 거부 가능, 국외는 명시적으로 허용한 뒤에만.

| 파일 | 하는 일 |
| --- | --- |
| `config.ts` | 켜짐 판정(`reportingConfig`)(동의 판정은 `lib/analytics/consent.ts`). SDK를 import하지 않는다 |
| `sanitize.ts` | 전송 허용 목록. 이벤트를 허용 필드만으로 다시 만든다 |
| `report.ts` | 앱 코드가 쓰는 유일한 호출 `reportHandledError`, Next 요청 오류용 `reportRequestError`. SDK를 import하지 않는다 |
| `failures.ts` | **보고할 처리된 실패의 단일 목록.** `logFailure`의 scope → 고정 `area`·`operation`. 목록에 없으면 Worker 로그에만 남는다 |
| `sdk-options.ts` | 브라우저·Worker 공통 SDK 설정(수집 항목 전부 끔, 전송 직전 재검사) |
| `browser.ts` | 브라우저 SDK 시작. 루트 `instrumentation-client.ts`가 동의 후에만 동적으로 불러온다 |
| `worker.ts`, `worker-sdk.ts` | Worker 진입점(루트 `worker.ts`)용 래퍼. 켜진 요청이 처음 올 때만 SDK 모듈을 실행한다 |

## 규칙
- 서버에서 잡은 실패는 `logFailure`를 부르고, 보고가 필요하면 `failures.ts`에 한 줄 추가한다. 결제·생성 접수·큐 경로의 새 scope는 목록에 넣거나 `scripts/test-sentry-failures.cjs`의 로그 전용 목록에 이유와 함께 적어야 테스트가 통과한다.
- 앱 코드는 `report.ts`만 import한다. `@sentry/*`를 직접 import하지 않는다.
- `reportHandledError`의 `operation`·`code`는 코드에 적은 고정 소문자 이름만. ID, 사용자 입력, 오류 원문, URL을 넣지 않는다. 형식이 어긋나면 고쳐 보내지 않고 버린다.
- 보낼 필드를 늘리려면 `sanitize.ts`의 허용 목록과 `scripts/test-sentry-reporting.cjs`의 기대값을 같은 커밋에서 바꾼다. 오류 메시지, 요청 본문, 프롬프트, 이미지, 쿠키, 쿼리, 사용자 식별자는 추가하지 않는다.
- Replay, 추적(tracing), 로그, 기본 통합은 켜지 않는다. SDK 네임스페이스 전체를 값으로 넘기지 않는다(번들이 커진다).
- 설정 이름: 브라우저 `NEXT_PUBLIC_SENTRY_ENABLED`·`_DSN`·`_ENVIRONMENT`·`_RELEASE`(빌드 때 고정), Worker `SENTRY_ENABLED`·`SENTRY_DSN`·`SENTRY_ENVIRONMENT`·`SENTRY_RELEASE`. 환경 이름은 `production`·`preview`·`development`·`test`만.
- 브라우저 소스맵은 `npm run cf:build`가 Sentry에 올린 뒤 배포 파일에서 지운다(`scripts/sentry-sourcemaps.cjs`). 맵이 남아 있으면 `cf:deploy`가 멈춘다. 전송하는 파일 이름은 `app:///static/chunks/…`로 고정하고 빌드의 debug ID로 맵을 찾는다.
- 보내는 항목이나 기준을 바꾸면 처리방침·쿠키 정책·배너 문구도 함께 고친다.
- 켜기, 실제 수신 확인, 릴리스·소스맵·알림 설정은 사용자 승인 후.

## 테스트
- `scripts/test-sentry-failures.cjs`(보고 목록), `scripts/test-sentry-reporting.cjs`(정책·허용 목록), `test-sentry-browser.cjs`, `test-sentry-worker.cjs`(실제 SDK + 메모리 transport). 공용 준비는 `scripts/sentry-test-kit.cjs`.
- `scripts/e2e-sentry-smoke.cjs` — 로컬 수집기로 빌드된 Worker와 브라우저를 검증. `npm test`에 포함되지 않는다. 실행법은 파일 머리 주석.
