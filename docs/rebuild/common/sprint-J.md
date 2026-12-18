# 스프린트 J · QStash 재전달·미발행 복구 결과

적은 날: 2026-12-18

**재전달이 와도 유료 이미지 요청을 다시 보내지 않는 실행 임대, 저장된 결과의 복구, 신규 접수만 발행하는 outbox 발행기, 실패 콜백 기록을 로컬에 구현했다.** 두 스위치가 꺼져 있으면 기존 동작 그대로다. 운영 DB·Worker·QStash·유료 호출·배포·커밋은 하지 않았다. 변경은 `/tmp/ct18/queue`(`sprint/queue`, 기준 `7479703`)에 미커밋으로 남겼다.

[인계 J절](2026-12-17-session-handoff.md) · [큐·반환 설계](2026-12-17-queue-refund.md) · B의 계약은 `sprint/refund`의 `0022_atomic_generation_failure.sql`

## 결과 요약

적은 날: 2026-12-18

| 항목 | 실제 결과 |
| --- | --- |
| 타입 검사 `npx tsc --noEmit` | 통과(종료 코드 0) |
| 린트 `npm run lint` | 통과(종료 코드 0) |
| 신규 테스트 `scripts/test-generation-delivery.cjs` | 41건 통과, 실패 0 |
| 전체 `npm test` | 585건 중 통과 584, 실패 0, 건너뜀 1(기존 리그 매핑 테스트). 약 288초 |
| 격리 DB(메모리 PGlite 0.6.2) | 0001~0010 → B의 0022 → 0023 → 0023 검증 → 0022 검증 순서로 끝까지 통과. 0022 없이 0023을 적용하면 `REQUIRES_0022`로 거부 |
| 변이 확인 | SQL 2곳, 코드 2곳을 일부러 망가뜨렸을 때 검증·테스트가 실패함을 확인하고 원복 |
| B가 고친 `test-qstash-jobs.cjs`를 이 트리에 임시 실행 | 11건 중 10건 통과. 실패 1건은 B의 reap 라우트가 이 트리에 없어서 생긴 것으로 병합하면 해소될 항목 |

통과로 보고하지 않는 것: 다중 세션 동시 경합(행 잠금 경쟁), `SKIP LOCKED` 동시 선점, 실제 QStash 전달·콜백 본문 형식, 실제 R2, OpenNext 빌드, 0011 이후 마이그레이션과의 동시 적용. PGlite는 단일 연결이라 경합은 순차 재현만 했다.

## 결정

적은 날: 2026-12-18

1. **스위치 두 개로 단계 적용한다.** `GENERATION_EXECUTION_LEASE=true`가 실행 임대·결과 복구를, 여기에 `GENERATION_OUTBOX_PUBLISH=true`를 더하면 outbox 발행을 켠다. 기본은 둘 다 꺼짐이다. 0022·0023 적용 전에 코드가 먼저 배포돼도 생성이 깨지지 않고, 설계 문서의 "선점·결과 복구 → 신규 발행 일부 적용" 순서를 그대로 따른다. 발행은 재발행을 하므로 임대 없이는 켜지지 않게 했다.
2. **종료와 반환은 전부 B의 0022에 맡긴다.** 0023의 함수는 어떤 것도 실패 처리나 크레딧 반환을 하지 않는다. 실패는 항상 `markFailed(id, message, false, 실행ID)`로 간다. 실행 ID가 다르면 0022가 거부하므로 늦게 끝난 이전 실행이 새 실행을 실패·환불시킬 수 없다.
3. **유료 요청 직전에 의도를 커밋한다.** `claimed → submitted → reserved → stored` 단계를 DB에 남긴다. `submitted` 이후에는 임대가 끝나도 다시 선점하지 않고 `uncertain`(결과 미상)으로 분류해 실패·반환만 한다. 공급자 과금 여부는 로그(`provider outcome unknown`)로 남겨 별도 조사한다.
4. **유료 요청 뒤의 실패는 첫 전달에서도 확정한다.** 기존에는 첫 전달 실패 시 500으로 재전달을 받아 어댑터 내부 재시도 3회가 한 번 더 돌 수 있었다(최대 2×3). 임대 경로에서는 요청 전 실패만 재전달로 넘기고, 요청 후 실패는 바로 실패·반환하고 200으로 끝낸다(최대 1×3).
5. **결과 경로는 업로드 전에 예약한다.** 0022는 `execution_result_path`가 있으면 실패·회수를 막으므로, 예약 뒤에는 복구만 그 건을 정리할 수 있다. 업로드 오류가 나면 객체가 실제로 저장됐는지 크기·SHA-256으로 확인해, 저장됐으면 완료로 진행하고 없거나 다르면 예약을 풀고(`release_generation_result`) 실패 처리한다. 저장소를 읽지 못해 판단할 수 없으면 아무것도 바꾸지 않고 5xx로 다시 시도한다.
6. **기존 접수 함수를 바꾸지 않는다.** `enqueue_generation_for_publish`·`enqueue_quality_retry_for_publish`가 기존 함수를 호출하고 같은 트랜잭션에서 그 트랜잭션이 만든 outbox 행에만 발행 모드를 적는다. F가 `enqueue_metered_generation`을 고쳐도 충돌하지 않는다. 0023 이전 행은 모드가 없어 발행기가 영영 선점하지 않는다. 시연은 `demo` 모드로 적혀 발행되지 않고, 유료 실행 선점도 `blocked`로 거부된다.
7. **대기 중인 전달은 회수기가 건드리지 않게 한다.** 발행이 기록되면 대기 행의 `execution_expires_at`을 전달 창(5분) 끝으로 둔다. 0022의 `generation_reap_due`가 이 값이 미래면 제외하므로 20분 규칙이 유효한 대기 작업을 끊지 않는다. 창이 끝나도 시작하지 않았으면 발행기가 다음 회차(새 중복 제거 키)로 다시 보내고, 6회를 넘기면 0022로 실패·반환한다.
8. **응답 유실은 같은 키로 다시 보낸다.** 발행 결과를 모르면 회차를 올리지 않고 같은 중복 제거 키(`generation-<id>`)로 재발행한다. 회차 0의 키는 기존과 같아 배포 전후 메시지가 섞여도 중복 제거된다.
9. **실패 콜백은 기록과 창 종료만 한다.** 메시지 ID로 한 번만 기록하고, 맞는 발행이 있으면 전달 창을 끝내 발행기와 회수기가 다시 보게 한다. 환불하지 않는다. 모르는 ID는 대사용으로 남긴다. 콜백의 헤더·원문·응답은 저장하지도 로그에 남기지도 않는다.
10. **B 소유 파일은 고치지 않았다.** `finalize.ts`, reap 라우트, `test-qstash-jobs.cjs`, `test-reaper-timeout.cjs`는 그대로다. 그 테스트들이 계속 통과하도록 run 라우트의 임대 경로는 스위치가 켜졌을 때만 지연 로드한다.

## 변경 전후

적은 날: 2026-12-18

| 상황 | 이전(스위치 꺼짐, 현행) | 이후(스위치 켜짐) |
| --- | --- | --- |
| 첫 실행 중 재전달 | 재시도 헤더가 있으면 `processing`을 그대로 재개 → 유료 요청 중복 가능 | `active`로 건너뜀. 유료 요청 0 |
| 유료 요청 후 실패(첫 전달) | 500 → 재전달 → 다시 요청 | 실행 ID로 실패·반환, 200 |
| 유료 요청 전 실패(첫 전달) | 500 → 재전달이 재개 | 임대 반납 후 500 → 재전달이 새 실행으로 선점 |
| 요청 중 프로세스 종료 | 150분 뒤 회수 | 임대 만료 후 재전달·발행기가 `uncertain`으로 실패·반환. 재요청 없음 |
| 결과 저장 후 완료 기록 실패 | 200으로 끝, 150분 뒤 회수·환불(결과 유실) | 500. 재전달·발행기가 객체를 확인하고 완료만 다시 기록 |
| 업로드 오류 | 실패 처리(객체가 실제로는 있을 수 있음) | 객체 확인 후 있으면 완료, 없으면 예약 해제·실패 |
| 늦게 끝난 이전 실행 | 상태만 맞으면 완료·실패 가능 | 실행 ID 불일치로 거부, 자기 객체 삭제 |
| 접수 후 발행 실패 | 즉시 실패·환불, 503 | 202 유지, 발행기가 나중에 발행. 6회 소진 때만 실패·반환 |
| 발행 성공 응답 유실 | 실패·환불했는데 실제로는 전달될 수 있음 | 같은 키로 재발행(중복 제거), 중복 전달은 임대가 차단 |
| 과거 `pending`·시연 행 | 발행기 없음 | 발행 대상에서 제외, 시연은 유료 실행 거부 |
| 최종 실패 통지 | 없음(200 응답은 DLQ에 안 남음) | 실패 콜백을 메시지 ID로 1회 기록 |

수치로 바뀐 것: 메시지 1건당 가능한 최대 이미지 요청 수 6 → 3(어댑터 내부 재시도는 그대로). 운영 지연·DLQ 수 등은 측정하지 않았다.

## 변경 파일

적은 날: 2026-12-18

| 파일 | 내용 |
| --- | --- |
| `supabase/bootstrap/0023_generation_delivery.sql` (신규) | `generations.execution_stage`·`execution_output`, `job_outbox`의 모드·임대·회차·메시지 ID·전달 창 열, `job_delivery_failures` 표, 함수 14개. 추가형, 0022 필요, service_role 전용 |
| `supabase/bootstrap/0023_generation_delivery_verify.sql` (신규) | 가짜 행으로 11개 묶음 단언 후 롤백 |
| `lib/jobs/execution.ts` (신규) | 선점·제출·예약·확정·해제 RPC 래퍼 |
| `lib/jobs/leased-run.ts` (신규) | 임대 기반 전달 처리, 멈춘 실행 정리, 주기 정리 |
| `lib/jobs/publish.ts` (신규) | outbox 선점·발행·기록, 접수 직후 발행 |
| `lib/jobs/qstash.ts` | 스위치 2개, 경로 상수 2개, `publishGenerationMessage`(실패 콜백 포함). 기존 `makeQstashQueue`는 그대로 |
| `lib/generation/run.ts` | `runGeneration(id, hooks?)` 체크포인트 4개. 훅이 없으면 이전과 같다 |
| `app/api/jobs/run/route.ts` | 스위치가 켜지면 임대 경로로 위임 |
| `app/api/jobs/publish/route.ts` (신규) | 서명된 주기 호출: 멈춘 실행 정리 + 미발행 발행 |
| `app/api/jobs/failed/route.ts` (신규) | 서명된 실패 콜백 기록 |
| `app/api/generate/route.ts`, `app/api/characters/from-concept/route.ts`, `app/api/generations/[id]/retry/route.ts` | 발행 스위치가 켜지면 발행 모드 접수 함수와 outbox 발행 사용 |
| `scripts/test-generation-delivery.cjs` (신규) | 회귀 테스트 41건 |

## B와의 계약

적은 날: 2026-12-18

0023이 0022에서 실제로 쓰는 것:

- `generations.execution_id`·`execution_expires_at`·`execution_result_path` 세 열. 없으면 0023이 `REQUIRES_0022`로 멈춘다.
- `fail_generation_atomic`: 회수가 아니면 `execution_id`가 넘긴 시도 ID와 같아야 종료한다. `execution_result_path`가 있으면 종료하지 않는다.
- `generation_reap_due`: `execution_expires_at`이 미래면 회수하지 않는다. 대기 행에 전달 창을 적는 방식(결정 7)이 여기에 의존한다.
- `markFailed(generationId, message, isDemo=false, attemptId?)`. 이 트리의 `finalize.ts`는 아직 3인자라 `leased-run.ts`에서 4인자 타입으로 받아 호출한다. 병합 후 그 한 줄(`failExecution` 캐스트)은 `markFailed` 직접 호출로 바꿔도 된다.

B에게 알릴 점: 임대 경로에서 `processing` 행은 최대 16분 임대 뒤 발행기가 정리하므로 150분 회수는 발행기가 멈췄을 때의 마지막 방어선이 된다. 예약만 있고 정리되지 않은 행(`stored_not_done`)은 회수기가 건드리지 못하므로 발행기 스케줄이 반드시 있어야 한다.

## 기존 테스트가 다루던 범위

적은 날: 2026-12-18

- `test-qstash-jobs.cjs`: 발행 요청 모양, 서명 검증, 최초 선점, 중복 첫 전달 무시, 재시도 시 `processing` 재개, 최종 실패 200. 재개가 유료 요청을 반복한다는 점은 단언 대상이 아니었다.
- `test-job-dispatch.cjs`: 발행 예외 시 즉시 실패 처리. 응답 유실은 다루지 않는다.
- `test-quality-retry-api.cjs`, `test-beta-quota.cjs`, `test-generation-resource-security.cjs`, `test-legacy-enqueue-migration.cjs`: 접수 라우트의 거절·정리·RPC 이름. 발행 복구는 없다.
- 임대, 결과 복구, 미발행 복구, 실패 콜백, 과거·시연 행 차단을 다루는 테스트는 없었다. 이 파일들은 수정하지 않았고 스위치가 꺼진 상태에서 전부 그대로 통과한다.

## 조건과 성공 사례

적은 날: 2026-12-18

| 시험 | 입력 | 확인한 것 | 근거 |
| --- | --- | --- | --- |
| Q3 | 커밋 직후 종료, 발행 응답 유실, 창 종료 뒤 재발행 | 무장된 대기 행만 선점, 같은 회차 재발행, 창 종료 시 다음 회차, 과거·시연 행 발행 0 | 검증 SQL 1·2·3·8, 테스트 "outbox publishing" 묶음 |
| Q4 | 첫 실행 중 재전달, 응답 유실, 임대 만료 후 늦은 완료 | 중복 유료 요청 0, `uncertain` 식별, 이전 실행의 제출·예약·확정 거부 | 검증 SQL 4·5·6, 테스트 "one active execution" 묶음 |
| Q5 | 업로드 직후 DB 오류, 완료 기록 실패, 객체 누락·불일치 | 유효한 결과는 재생성 없이 완료, 불완전 객체는 삭제 후 실패, 판단 불가면 보류 | 검증 SQL 6·7, 테스트 "stored results" 묶음 |
| Q6 | 실패 콜백 중복·모르는 ID·기록 실패 | 1회만 기록, 환불 0, 모르는 ID 보관, 기록 실패 시 5xx | 검증 SQL 9, 테스트 "failure callback" 묶음 |
| Q7 | 429, 큐 오류, 긴 대기 | 발행 지연은 실패가 아니라 보류, 전달 창 동안 회수 제외, 6회 소진 때만 종료 | 검증 SQL 3·11, 테스트 429·소진 사례 |

부분만 확인한 것: Q6의 "회수기 일시 정지·마지막 성공 시각"은 `generation_delivery_audit()`의 `last_published_at`·`oldest_unpublished_seconds`로 조회만 가능하게 했고 경보는 없다. Q7의 실제 동시성 한도·대기 지연 분포는 측정하지 않았다.

## 재현 명령

적은 날: 2026-12-18

```sh
cd /tmp/ct18/queue
npx tsc --noEmit && npm run lint
node --test scripts/test-generation-delivery.cjs
node --test --test-concurrency=1 scripts/test-{qstash-jobs,reaper-timeout,job-dispatch,quality-retry-api,generation-slot-migration,generation-delivery,beta-quota,generation-resource-security,legacy-enqueue-migration}.cjs scripts/test-diagnose-generation.mjs
npm test
```

격리 DB는 아래를 임시 폴더에 `verify.mjs`로 저장하고, 그 폴더에 오프라인 캐시의 `@electric-sql/pglite@0.6.2`를 둔 뒤 `node verify.mjs <이 트리>/supabase/bootstrap/ <0022가 있는 트리>/supabase/bootstrap/`로 실행했다. 연결은 메모리 안에만 있다. 끝까지 가면 `DONE`, 단언이 깨지면 `FAILED at <단계> | <단언 이름>`을 출력한다(이 하네스는 `NOTICE`를 출력하지 않아 `VERIFY_OK` 문자열 대신 예외 없음으로 판정했다).

```js
import fs from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
const [root, b22] = process.argv.slice(2)
const db = new PGlite({extensions:{pgcrypto}})
const sql = f => fs.readFileSync(f, 'utf8')
let step = 'init'
try {
  await db.exec("create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$ select null::uuid $$; create schema storage; create table storage.buckets(id text primary key,name text,public boolean);")
  for (const f of fs.readdirSync(root).filter(f => f.endsWith('.sql') && !f.includes('verify')).sort().slice(0, 10)) { step = f; await db.exec(sql(root + f)) }
  step = '0022'; await db.exec(sql(b22 + '0022_atomic_generation_failure.sql'))
  step = '0023'; await db.exec(sql(root + '0023_generation_delivery.sql'))
  step = '0023 verify'; await db.exec(sql(root + '0023_generation_delivery_verify.sql'))
  step = '0022 verify after 0023'; await db.exec(sql(b22 + '0022_atomic_generation_failure_verify.sql'))
  console.log('DONE')
} catch (e) { console.log('FAILED at', step, '|', e.message, '|', e.where ?? ''); process.exitCode = 1 }
finally { await db.close() }
```

검증 SQL을 쓰면서 확인한 점: 한 조건식 안에 부작용이 있는 함수 호출을 여러 개 넣으면 평가 순서가 보장되지 않아 단언이 흔들렸다. 그래서 부작용 호출은 문장 하나씩으로 나눴다.

## 사람이 확인할 것

적은 날: 2026-12-18

1. **적용 순서 승인.** 0022 → 0023(드라이런: 마이그레이션 + 검증을 한 트랜잭션으로 롤백 실행) → 코드 배포(스위치 꺼짐) → `GENERATION_EXECUTION_LEASE=true` → 관찰 → `GENERATION_OUTBOX_PUBLISH=true`. 운영 DB에서는 0011~0021이 함께 있는 상태로 검증 SQL을 돌려야 한다(로컬은 0001~0010 + 0022만).
2. **발행기 스케줄 등록(외부 변경).** `/api/jobs/publish`를 서명 호출하는 QStash 스케줄이 없으면 임대를 켰을 때 멈춘 실행 정리와 미발행 복구가 동작하지 않는다. 주기 1분은 제안값이며 등록 스크립트는 만들지 않았다. 스케줄 없이 스위치를 켜지 않는다.
3. **`wrangler.jsonc` vars.** 두 스위치를 파일에 적어야 한다(배포가 vars를 통째로 덮어쓴다). 이 파일은 고치지 않았다.
4. **실패 콜백 본문 형식.** `sourceMessageId`·`dlqId` 필드명은 QStash 문서 기준이며 실제 콜백으로 확인하지 않았다. 개발 서버나 승인된 시험 메시지로 한 번 확인이 필요하다.
5. **전달 창 5분·발행 6회·실행 임대 16분.** 운영 지연 분포 없이 정한 값이다. Flow Control을 쓰거나 대기가 길어지면 창을 늘려야 한다.
6. **기존 진행 중 작업.** 임대를 켜는 순간 옛 코드가 선점한 `processing` 행은 재시도 전달에서만 이어받는다(이전과 같은 동작, 그 한 번은 유료 요청이 반복될 수 있다). 진행 중 작업이 없을 때 켜는 편이 안전하다.
7. **화면 문구.** 새 실패 사유 두 가지 중 "결과를 확인하지 못함"은 기존 시간 초과 문구로, "결과 저장 실패"는 기본 혼잡 문구로 보인다. 문구를 따로 둘지 판단이 필요하다.
8. **A(Sentry) 연동.** 200으로 끝내는 실패 경로는 지금 `logFailure`·`console.warn`만 남긴다. 통합 담당이 아래 "계측 지점" 표의 위치에 `reportHandledError`를 연결한다.

## 계측 지점(통합 담당이 `reportHandledError`를 연결할 곳)

적은 날: 2026-12-18

Sentry는 이 브랜치에서 가져오지 않았다. 아래는 오류를 처리하고 응답을 정상 종료하는 지점과 판단 지점이며, 로그 범위 문자열은 안정적으로 유지한다. 전달할 필드는 `generationId`, 단계, 결과 코드까지만이고 프롬프트·경로·메시지 원문은 넣지 않는다.

| 파일 · 위치 | 로그 범위 또는 결과 코드 | 응답 | 뜻 |
| --- | --- | --- | --- |
| `lib/jobs/leased-run.ts` `runLeasedDelivery` | `jobs run claim failed` | 500 | 선점 RPC 오류 |
| 같은 파일 `runClaimed` | `jobs run generation failed` + `phase`(`prepare`·`submitted`·`reserved`·`stored`) | prepare·비최종 500, 그 외 200 또는 500 | 실행 실패. `submitted`면 유료 요청 뒤 실패 |
| 같은 파일 `runClaimed` | `jobs run release failed` | 500 | 요청 전 실패의 임대 반납 실패 |
| 같은 파일 `runClaimed` | `jobs run markFailed failed` | 500 | 실패·반환을 기록하지 못함 |
| 같은 파일 `runClaimed` | `jobs run markDone failed after a stored result` | 500 | 결과는 저장됐고 완료 기록만 실패(복구 대상) |
| 같은 파일 `runClaimed` | `execution lost its job`(경고), 결과 `lost` | 200 | 늦은 실행이 소유권을 잃음 |
| 같은 파일 `resolveStalledExecution` | `provider outcome unknown`(경고), 결과 `failed_uncertain` | 200 | 유료 요청 결과 미상 → 공급자 비용 조사 대상 |
| 같은 파일 `resolveStalledExecution` | 결과 `failed_store`, `recovered` | 200 | 저장 실패 확정 / 재생성 없이 복구 |
| 같은 파일 `runLeasedDelivery` | `jobs run recovery failed` | 500 | 복구 중 DB·저장소 판단 불가 |
| 같은 파일 `runLeasedDelivery` | `demo job refused as a paid run`(경고), 결과 `blocked` | 200 | 시연 행의 유료 실행 차단 |
| 같은 파일 `discardObject` | `jobs run orphan result cleanup` | — | 주인 없는 결과 객체 삭제 실패 |
| 같은 파일 `recoverStalledExecutions` | `jobs recovery sweep` | 집계 `failures` | 주기 정리 중 1건 실패 |
| `lib/jobs/publish.ts` | `jobs publish failed` + 분류(`rate_limited`·`queue_unavailable`·`queue_rejected`·`publish_error`) | 보류 | 발행 실패 또는 응답 미상 |
| 같은 파일 | `jobs publish retry not recorded`, `jobs publish not recorded` | 보류 | 발행 결과를 DB에 적지 못함 |
| 같은 파일 | `jobs publish markFailed failed`, 집계 `failed` | — | 발행 6회 소진 후 종료 |
| 같은 파일 | `jobs publish after accept failed` | 202 유지 | 접수 직후 발행 실패(발행기가 복구) |
| `app/api/jobs/publish/route.ts` | `jobs/publish recovery`, `jobs/publish outbox` | 500 | 주기 호출의 절반이 실패 |
| `app/api/jobs/failed/route.ts` | `jobs/failed record` | 500 | 콜백 기록 실패 |
| 같은 파일 | `malformed callback`, `delivery failure for an unknown message`(경고) | 200 | 읽을 수 없는 콜백 / 대사 대상 ID |

## 남은 위험

적은 날: 2026-12-18

- 생성 전 분석 호출(`PRE_ANALYSIS_MODE=full`)은 `submitted` 이전 단계다. 그 단계에서 죽고 다시 선점되면 분석 호출이 한 번 더 나간다(이미지 요청은 아님).
- R2 읽기 오류가 "없음"으로 보일 수 있다(`readMappedImage`가 조회 실패를 404로 돌린다). 복구가 유효한 결과를 실패·반환 처리할 수 있으나 과금 손해는 사용자에게 가지 않는다.
- 복구로 완료된 건은 공급자 감사 기록(`recordProviderAudit`)과 검색 사용 기록이 남지 않는다.
- 발행기가 멈추면 예약된 행(`stored_not_done`)이 남는다. `generation_delivery_audit()`로 셀 수 있고 독립 경보는 없다.
- 과거 `pending` outbox 행은 손대지 않았다. `legacy_pending`으로 수만 볼 수 있다.

## 복구 방법

적은 날: 2026-12-18

- 문제가 보이면 `GENERATION_OUTBOX_PUBLISH`를 먼저 끄고, 필요하면 `GENERATION_EXECUTION_LEASE`도 끈다. 끄면 접수·실행은 기존 경로로 돌아간다. 0023의 열·함수는 남겨도 기존 경로가 읽지 않는다.
- 임대를 끌 때 `execution_result_path`가 남은 `processing` 행이 있으면 회수기가 처리하지 못한다. 끄기 전에 `generation_delivery_audit()`의 `stored_not_done`·`uncertain`이 0인지 확인하고, 남아 있으면 발행기 라우트를 한 번 더 호출해 정리한다.
- 코드 변경은 미커밋이므로 `git checkout -- <파일>`과 신규 파일 삭제로 되돌릴 수 있다.

## 문서 수정안

적은 날: 2026-12-18

공용 문서와 폴더 `AGENTS.md`, TODO, 색인은 고치지 않았다. 병합 때 아래를 반영한다.

- `lib/jobs/AGENTS.md` 표에 추가: `execution.ts`(실행 임대 RPC 래퍼), `leased-run.ts`(임대 경로의 전달 처리·복구), `publish.ts`(outbox 발행기). 규칙에 추가: "스위치 `GENERATION_EXECUTION_LEASE`·`GENERATION_OUTBOX_PUBLISH`(기본 꺼짐). 켜면 재전달은 유료 요청을 반복하지 않고, 발행 실패는 503이 아니라 발행기 복구다." 테스트 목록에 `scripts/test-generation-delivery.cjs`.
- `app/api/jobs/AGENTS.md` 표에 추가: `publish/`(서명된 주기 호출. 멈춘 실행 정리와 미발행 발행. 유료 요청 없음), `failed/`(QStash 실패 콜백. 메시지 ID만 기록, 환불 없음). 규칙의 "재시도 1회" 줄에 "임대 경로에서는 유료 요청 전 실패만 재전달로 넘긴다" 추가.
- `supabase/bootstrap/AGENTS.md`: 적용 후 0023 한 줄(0022 필요, 앱은 0023이 없어도 스위치가 꺼져 있으면 동작).
- `scripts/AGENTS.md` 운영 설정 목록: 두 스위치.
- `docs/rebuild/features/generation/incidents/runbook-generation-stuck.md`: `generation_delivery_audit()` 조회와 `uncertain`·`stored_not_done` 해석.
