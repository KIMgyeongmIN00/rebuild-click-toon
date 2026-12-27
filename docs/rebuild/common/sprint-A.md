# 스프린트 A · Sentry 초기화·오류 필터 결과

적은 날: 2026-12-18

- 기준: `7479703` (브랜치 `sprint/sentry`, 작업 트리 `/tmp/ct18/sentry`). 독립 커밋은 `0845274`다.
- 외부 영향 없음: 실제 Sentry 전송, 배포, secret 변경, 유료 호출 없음. 모든 검증은 메모리 transport와 `127.0.0.1` 수집기로 했다.
- 기본 상태는 **꺼짐**이다. 이 변경을 병합·배포해도 설정을 넣기 전에는 아무것도 보내지 않는다.

## 무엇이 바뀌었나

| 파일 | 상태 | 내용 |
| --- | --- | --- |
| `worker.ts` | 신규 | Worker 전용 진입점. OpenNext가 만든 핸들러를 감싸고 Durable Object를 다시 export |
| `wrangler.jsonc` | 수정 | `main`을 `.open-next/worker.js` → `worker.ts`로. `vars`는 건드리지 않음 |
| `instrumentation-client.ts` | 신규 | 브라우저 관문. 설정과 동의가 있을 때만 SDK 청크를 동적으로 불러옴 |
| `instrumentation.ts` | 신규 | Next `onRequestError`를 보고 인터페이스로 전달(잡히지 않은 서버 오류) |
| `lib/observability/` | 신규 | `config`·`sanitize`·`report`·`sdk-options`·`browser`·`worker`·`worker-sdk`·`AGENTS.md` |
| `scripts/test-sentry-{reporting,browser,worker}.cjs`, `scripts/sentry-test-kit.cjs` | 신규 | 회귀 테스트 14건(`npm test`에 포함) |
| `scripts/e2e-sentry-smoke.cjs` | 신규 | 오프라인 Worker·브라우저 스모크(`npm test` 미포함) |

`package.json`·`package-lock.json`은 그대로다(`@sentry/browser`·`@sentry/cloudflare` 11.27.0이 이미 설치돼 있었다). 루트 레이아웃, TODO, 문서 목록은 고치지 않았다.

소유 범위 밖으로 하나 더했다: `instrumentation.ts`. Next는 라우트·페이지에서 던진 오류를 자체적으로 500으로 바꾸므로 Worker 진입점에서는 보이지 않는다. 이 파일이 없으면 서버 오류 대부분을 놓친다. 내용은 전달 한 줄이고 SDK를 import하지 않는다.

## 결정

1. **세 가지가 모두 맞아야 켜진다.** `ENABLED`가 정확히 `"true"`, DSN이 유효, 환경 이름이 `production`·`preview`·`development`·`test` 중 하나. 하나라도 빠지면 SDK를 시작하지 않는다. DSN은 https만 받고, http는 로컬 수집기(`127.0.0.1`·`localhost`)에 한해 허용한다.
2. **브라우저는 명시적 허용만.** 기존 쿠키 선택(`clicktoon:cookie-consent`)이 `granted`일 때만 보낸다. Mixpanel과 달리 "한국 방문자는 답이 없으면 수집"을 적용하지 않았다. 답이 없거나 거부면 SDK 청크도 내려받지 않는다. 이벤트마다 선택을 다시 읽으므로 철회하면 새로고침 없이 멈춘다.
   - 영향: 한국 방문자는 배너를 보지 않으므로, 쿠키 정책 화면에서 직접 허용한 사람의 브라우저 오류만 들어온다. 수집 범위를 넓히려면 `lib/observability/config.ts`의 `consentAllowsErrorReports` 한 곳을 바꾸면 된다. **사용자 결정 필요.**
3. **서버(Worker) 이벤트에는 동의 관문이 없다.** 사용자 식별자, IP, 요청 내용을 전혀 싣지 않기 때문이다. 이 판단도 확인이 필요하다.
4. **허용 목록으로 다시 만든다.** 이벤트에서 지우는 방식이 아니라, 허용한 필드만 골라 새 객체를 만든다. 큐에 넣기 전(`beforeSend`)과 전송 직전(`beforeEnvelope`) 두 번 적용한다. 필터가 예외를 내면 원본을 보내지 않고 버린다.
5. **SDK 기본 수집은 전부 끔.** v11은 `dataCollection` 기본값이 모두 수집이다(사용자 정보·쿠키·헤더·본문·쿼리·AI 입출력·지역 변수). 12개 항목을 명시적으로 끄고 `satisfies ExhaustiveDataCollection`으로 묶어, SDK가 항목을 추가하면 타입 검사가 실패하게 했다. 기본 통합도 끄고(`defaultIntegrations: false`) 전역 오류 처리기·중복 제거·허용 목록 통합만 넣었다. Replay, 추적, 로그, 세션, breadcrumb, 자동 AI 추적, 외부 요청 추적 헤더는 없다.
6. **앱 코드는 SDK를 모른다.** `reportHandledError`는 `globalThis`에 등록된 sink로 넘긴다. Worker 진입점과 Next 서버가 서로 다른 번들이어도 동작하고, sink가 없으면 버린다.
7. **Worker는 공식 `withSentry`를 쓰되 지연 실행한다.** 꺼져 있으면 원래 핸들러를 그대로 호출하고 SDK 모듈을 실행하지 않는다.
8. **분당 상한.** 브라우저 10건, Worker isolate당 60건. 반복 실패가 할당량을 태우지 않게 한다.

### 전송되는 필드(전부)

`event_id`, `timestamp`, `platform`, `level`, `environment`, `release`(설정 시), 예외 1건(`type` = 코드의 클래스 이름, `value` = 태그로 만든 라벨, `mechanism`, 스택 프레임의 파일 끝 3단계·함수 이름·행·열), 태그(`area`, `operation`, `code`, `status`, `route`, `route_type`, `method`, `handled`, `runtime`), `fingerprint`, SDK 이름·버전과 `infer_ip: "never"`.

보내지 않는 것: 오류 메시지, 요청 URL·쿼리·본문·헤더·쿠키, 프롬프트, 이미지, 사용자 ID·이메일·IP, breadcrumb, `extra`·`contexts`, 지역 변수와 소스 줄, 트랜잭션 이름, 서버 이름.

## J에 넘기는 인터페이스

```ts
import { reportHandledError } from "@/lib/observability/report";

const taken = reportHandledError({
  area: "queue",                  // generation | queue | payment | storage | auth | rag | provider | request | client
  operation: "qstash.redeliver",  // 코드에 적은 고정 소문자 이름
  code: "publish_timeout",        // 선택. 고정 실패 코드
  status: 200,                    // 선택. 호출자에게 돌려준 HTTP 상태
  level: "warning",               // 선택. 기본 "error"
  error,                          // 선택. 클래스 이름과 스택만 사용, 메시지는 보내지 않음
  route: "/api/jobs/[kind]",      // 선택. 패턴만
  method: "POST",                 // 선택
});
```

- 동기 함수다. 기다리지 않고 예외를 던지지 않는다. 오류를 처리하고 200을 돌려주는 경로에서 그대로 부를 수 있다.
- 반환값은 sink가 받았는지(`true`)다. 꺼져 있거나 이름 형식(`^[a-z0-9][a-z0-9_.:-]{0,63}$`)이 어긋나면 `false`이고 아무것도 보내지 않는다. J의 테스트는 `setErrorSink`로 가짜 sink를 넣어 호출 내용을 단언하면 된다.
- 작업 ID, 사용자 ID, 메시지 ID, 공급자 응답 원문은 어디에도 넣지 않는다. 같은 `operation`·`code`는 한 묶음으로 집계된다.
- 영역 이름이 더 필요하면 `lib/observability/sanitize.ts`의 `ERROR_AREAS`에 추가한다(삭제·개명 금지).

## 변경 전후

| 항목 | 전 | 후 | 차이 |
| --- | --- | --- | --- |
| 꺼진 상태에서 실패 요청 3건의 전송 수 | SDK 없음 | 0 | — |
| 켠 상태에서 같은 요청의 응답 코드 | 500·500·200 | 500·500·200 | 같음 |
| 브라우저 첫 로드 JS(`rootMainFiles` 6개) | 443,284 B / gzip 131,790 B | 445,073 B / gzip 132,600 B | +1,789 B / gzip +810 B |
| 브라우저 지연 청크(동의 후에만 받음) | 없음 | 92,266 B / gzip 32,285 B | 신규 |
| 정적 JS 합계 | 3,428,125 B (51개) | 3,521,515 B (52개) | +93,390 B |
| Worker 업로드(`wrangler deploy --dry-run`) | 17,021.75 KiB / gzip 3,745.87 KiB | 17,669.98 KiB / gzip 3,883.19 KiB | +648 KiB / gzip +137 KiB (+3.7%) |

- 브라우저 "전"은 `instrumentation*.ts`를 잠시 빼고 `next build`한 값이다. Worker "전"은 같은 빌드에서 진입점만 `.open-next/worker.js`로 지정한 dry-run이다.
- 처음에는 SDK 네임스페이스를 통째로 넘겨 Worker가 gzip +300 KiB, 브라우저 청크가 gzip 145 KB였다. 이름 지정 import로 바꿔 위 값이 됐다.
- Worker 증가분의 대부분은 `@sentry/core`(334 KiB)와 `@sentry/cloudflare`(100 KiB)다. 더 줄이려면 `withSentry` 대신 `@sentry/core` 클라이언트를 직접 써야 하는데, 요청 격리와 flush를 직접 구현해야 해서 하지 않았다.
- D의 기준선 자료는 이 작업 트리에 없어 비교하지 못했다. 위 수치는 이 세션에서 잰 것이다.

## 검증 결과

| 명령 | 결과 |
| --- | --- |
| `node --test scripts/test-sentry-*.cjs` | 14건 통과, 실패 0 |
| `npx tsc --noEmit` | 통과 |
| `npm test` | 558건 중 557 통과, 실패 0, 건너뜀 1(기존 GLB 매핑 테스트) |
| `npm run cf:build`(로컬 DSN, 임시 Supabase 주소) | `OpenNext build complete` |
| `npx wrangler deploy --dry-run` | 번들 성공(위 크기). 업로드 없음 |
| `node scripts/e2e-sentry-smoke.cjs` | `sentry smoke: ok` |
| `npm run lint` | **실패(종료 134, 메모리 부족)**. 아래 참고 |
| `npx eslint --ignore-pattern ".open-next/**" --ignore-pattern ".wrangler/**"` | 통과(오류·경고 0) |

`npm run lint`는 `cf:build`가 만든 `.open-next/`까지 검사하다 메모리 부족으로 죽는다. `eslint.config.mjs`의 제외 목록에 `.open-next/**`와 `.wrangler/**`가 없기 때문이며 이번 변경과 무관하다. 설정 파일은 소유 범위 밖이라 고치지 않았다. 빌드 산출물이 없는 상태나 위 제외 옵션으로는 통과한다.

### 회귀 테스트가 고정한 조건과 성공 사례

| 구분 | 조건 | 기대 |
| --- | --- | --- |
| 차단 | 스위치 없음·대문자 `TRUE`·DSN 없음·형식 오류·외부 http·키 없는 DSN·환경 없음·모르는 환경 | 설정 `null` |
| 차단 | 브라우저 선택이 없음·거부·한국+무응답 | 전송 0건 |
| 차단 | 메시지만 있는 이벤트, 트랜잭션·리플레이 타입 | 버림 |
| 차단 | 세션·첨부·client report·트랜잭션·로그 항목이 섞인 봉투 | 오류 이벤트 1건만 남고 헤더의 `dsn`·`trace` 제거 |
| 차단 | 이름 형식이 틀린 `area`·`operation`·`code` | `false`, sink 호출 없음 |
| 허용 | 메시지·사용자·요청·쿠키·쿼리·본문·이미지·홈 경로·지역 변수를 심은 이벤트 | 허용 필드만 남은 정확한 결과와 일치, 두 번 적용해도 같음 |
| 허용 | 브라우저 허용 후 처리된 오류 보고 | 1건, 최상위 키 9개 고정, `infer_ip: never` |
| 허용 | Worker에서 200으로 응답하며 보고 | 응답 200, 1건, 태그 일치 |
| 허용 | Worker 핸들러가 던진 오류 | 다시 던져지고 1건, `handled: false`, 메시지 없음 |
| 중복 | 같은 오류 객체를 두 번 보고 | 1건 |
| 중복 | 브라우저 시작 함수를 두 번 호출 | 두 번째는 `false` |
| 필터 오류 | 읽을 때 예외를 내는 이벤트·봉투 | `beforeSend`는 `null`, 봉투는 비움 |
| 철회 | 허용 후 거부로 바꿈 | 이후 0건 |
| 기타 | 켠 Worker의 정상 요청 | 0건(세션·추적 없음) |
| 기타 | 켠 Worker 안에서 외부 `fetch` | `sentry-trace`·`baggage`·`traceparent` 헤더 없음 |
| 기타 | 모든 테스트 종료 시 | SDK가 호출한 `fetch` 0건 |

### 스모크 실측(로컬 수집기)

- 꺼짐: 실패 요청 2건 포함 3건 요청 → 수집 0건.
- 켬: 같은 요청 → Worker 이벤트 2건. 태그는 `/pricing`·`render`·`handled: no`와 `/api/feed`·`route`·`handled: no`. 쿼리와 쿠키에 심은 표식, 오류 원문 없음.
- 브라우저: 무응답 0건, 거부 0건, 두 경우 모두 SDK 청크 미다운로드. 허용 후 청크 로드, 잡히지 않은 오류와 거부된 Promise 2건 수집(`RangeError`·`TypeError`, 메시지 없음). 철회 후 0건. 저장된 허용으로 새로고침 후 2건. 로컬 밖으로 나가려던 요청 0건.

### 기존 테스트 범위

- 변경 전에는 오류 수집 코드와 테스트가 없었다. 가장 가까운 것은 `scripts/test-analytics.cjs`(Mixpanel 동의·속성 검증)이며 그대로 통과한다.
- 새 테스트는 `lib/observability/` 전체와 실제 SDK 두 개의 전송 경로를 덮는다. 루트의 `worker.ts`·`instrumentation*.ts`는 단위 테스트가 없고 스모크로만 확인했다.

## 검증하지 못한 것

- 실제 Sentry 수신, 릴리스·소스맵, 알림, 표본 추적. 승인 후 확인 대상이다. 지금은 스택의 파일·함수 이름이 번들 기준이라 소스맵 없이는 읽기 어렵다.
- 운영 Worker의 콜드 스타트 변화(gzip +137 KiB).
- 응답을 보낸 뒤 실행되는 `after()` 안에서 보고한 이벤트의 전달.
- 배포 경로. `main` 변경은 dry-run 번들까지만 확인했다. `npm run cf:deploy`는 실행하지 않았다.
- 한계 두 가지: SDK 청크를 받기 전에 난 초기 브라우저 오류는 놓친다. `error.tsx`가 잡은 React 오류는 보고하지 않는다(화면 쪽에서 `reportHandledError`를 부르면 된다).

## 사람이 확인할 것

1. 브라우저 동의 기준(결정 2)과 서버 무동의 기준(결정 3).
2. 켜기 전 쿠키 정책 화면(`app/(app)/policy/cookies`)과 처리방침에 오류 수집 항목 추가. 배너 문구는 Mixpanel만 언급한다.
3. Sentry 프로젝트 설정: IP 저장 금지, 서버 측 데이터 스크러빙, 보존 기간, 할당량 상한. HTTP 연결의 IP와 User-Agent는 SDK가 지울 수 없다.
4. 값 입력(사용자가 직접): 브라우저는 빌드 PC의 `.env.local`에 `NEXT_PUBLIC_SENTRY_*`, Worker는 `SENTRY_ENABLED`·`SENTRY_DSN`·`SENTRY_ENVIRONMENT`. `wrangler.jsonc`의 `vars`에 넣으면 같은 커밋에서 `scripts/AGENTS.md` 목록도 고친다.
5. 첫 배포 후 `/`, `/workshop`, `/pricing` 200과 Durable Object 동작. 진입점이 바뀌었다.

## 통합 판단과 고지 초안

적은 날: 2026-12-18

브라우저는 명시적 허용만 인정한다. Worker는 별도 설정으로 동작하며 두 채널 모두 운영에서 켜지 않았다. 아래는 검토용 초안이다. 기존 통계 허용이 오류 보고에도 적용되는지, 별도 선택과 재동의가 필요한지, 전송 지역·보존 기간·IP 처리를 확정하고 공개 고지를 승인하기 전에는 켜지 않는다.

> 선택 기능을 허용하면 브라우저 오류의 종류, 앱 코드 위치, 실행 환경을 Sentry에 보냅니다. 쿠키 설정에서 허용을 철회하면 이후 브라우저 오류 전송을 중단합니다. 서버 오류 보고는 별도로 관리합니다. 오류 본문과 그림, 입력 문장, 계정 정보는 보고 항목에서 제외합니다.

통합 과정에서 합성 사용자 경로와 UUID가 필터에 남는 실패를 재현했다. 이제 앱 청크와 Worker 파일명만 남기고 UUID와 숫자 ID 경로를 제외한다. 큐의 처리된 오류는 고정된 작업 이름만 전달한다. 실제 경로 대신 라우트 패턴만 전달하는 호출자 규칙도 유지한다. 전송 중단은 Worker 설정 해제와 공개 설정을 뺀 브라우저 재빌드로 한다. 진입점 복구 시 `lib/server/log.ts`가 보고 모듈을 참조하므로 모듈을 임의 삭제하지 않는다.

## 보고 범위 보완

적은 날: 2026-12-25

검수에서 잡아서 처리한 실패 중 큐 작업만 보고되고 PayApp 지급·취소·자동 환불 실패와 생성 접수·발행 실패가 빠지는 것을 확인했다. 보고 대상을 `lib/observability/failures.ts` 한 곳으로 옮기고 결제 5개, 생성 접수 3개, 직접 발행 2개를 추가했다. 결제·생성 접수·큐 경로에 등록하지 않은 실패가 생기면 `scripts/test-sentry-failures.cjs`가 실패한다. 조회 실패, 파일 정리, 자동 색인, 서명 검증 실패는 Worker 로그에만 남는다.

## 재현 명령

```sh
# 검수 브랜치의 저장소 루트에서 실행
node --test scripts/test-sentry-*.cjs
npx tsc --noEmit && npm test
NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_SENTRY_ENABLED=true \
  NEXT_PUBLIC_SENTRY_DSN=http://publickey@127.0.0.1:8977/1 NEXT_PUBLIC_SENTRY_ENVIRONMENT=test \
  NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:8978 NEXT_PUBLIC_SUPABASE_ANON_KEY=local-anon-placeholder \
  npm run cf:build
npx wrangler deploy --dry-run --outdir <임시 폴더>
node scripts/e2e-sentry-smoke.cjs
```

## Worker와 브라우저 오류 보고 켜기

적은 날: 2026-12-27

다음 통합 배포에서 서버와 브라우저 오류 보고를 함께 켠다(사용자 결정). 위 결정 2의 "브라우저는 명시적 허용만"은 이 절로 바뀌었다.

- **설정.** Worker secret `SENTRY_DSN`과 빌드 PC의 `.env.production.local`에 DSN을 넣었다. `wrangler.jsonc`에 스위치와 환경 이름이 있다. 지금 운영 중인 버전에는 스위치가 없어 아직 전송하지 않는다.
- **전송 기준.** 통계와 같다. 국내는 선택 전부터 수집하고, 처음 방문할 때 안내 창을 띄워 '필수만'으로 바로 끌 수 있게 했다(사용자 결정). 쿠키 정책 화면에서도 끌 수 있다. 국외는 허용한 뒤에만 보낸다. 거부는 통계와 함께 적용된다.
- **고지.** 처리방침의 수집 항목·위탁·국외 이전·자동 수집 장치, 쿠키 정책에 Sentry를 넣었다. 안내 창에는 '이용 통계와 오류 수집'으로만 적고 업체 이름은 넣지 않는다(사용자 결정). "접속 IP를 저장하지 않도록 설정"했다고 적었으므로 Sentry 프로젝트의 IP 저장 차단을 끄면 안 된다(2026-12-27 사용자가 켬).
- **소스맵.** 브라우저 코드만 올린다. 원본 코드가 들어 있으므로 업로드 뒤 배포 파일에서 지우고, 남아 있으면 배포를 멈춘다. Worker는 OpenNext와 Wrangler가 다시 묶어 원본까지 이어지는 맵이 없다. 서버 오류는 작업 이름과 경로로 찾는다.
- **알림 대상 추가.** `generation.stuck`(회수기가 멈춘 작업을 정리함), `generation.outcome_unknown`(유료 요청의 결과를 알 수 없음).
- 이벤트에는 작업 ID가 없다. 알림을 받으면 관리자 '생성 작업' 화면에서 같은 시각의 작업을 찾는다.

확인한 것: 운영과 같은 방식의 빌드를 로컬 수집기에 연결해 작업실에서 오류를 냈다. 국내 무응답은 수신했고 국외 무응답과 국내 거부는 0건이었다. 오류 문구는 전송되지 않았고, 소스맵으로 `canvas-toolbar.tsx`의 원래 줄까지 찾았다. 시험 빌드로 소스맵 업로드가 성공하는 것도 확인했다. 실제 Sentry 수신과 원본 위치 표시는 배포한 뒤 확인한다.
