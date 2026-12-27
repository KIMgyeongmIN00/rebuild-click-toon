루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# lib/jobs/ — 작업 큐

| 파일 | 하는 일 |
| --- | --- |
| `qstash.ts` | 큐 생성, `verifyQstashRequest`, 재시도 1회(outbox 발행은 10·30·90초 3회)·시도당 15분, 경로 `/api/jobs/run`·`/api/jobs/reap`. 자동 색인 발행 `publishVisualIndexJob`(`/api/jobs/index`, 재시도 0·3분, 작업 ID+발행 시각으로 중복 제거) |
| `execution.ts` | 실행 임대와 결과 예약·확인 RPC |
| `leased-run.ts` | 실행 소유권 확인과 저장 결과 복구 |
| `publish.ts` | outbox 선점·발행·기록. 발행 실패는 30초부터 두 배씩 늘려 다시 보내고 6회째 종료 |
| `queue.ts` | `JobQueue` 계약(`{ generationId }`) |
| `dispatch.ts` | `dispatchGeneration`: DB가 만든 작업을 큐에 보낸다. 보내지 못하면 바로 실패 처리·환불하고 `false` → 라우트는 503 `GENERATION_UNAVAILABLE` |
| `demo.ts` | 시연 모드: 이미지 저장소 어댑터로 `results/_demo/*`를 결과 경로에 복사 |

## 규칙
- Trigger.dev는 쓰지 않는다(삭제됨).
- 스케줄 등록은 `scripts/qstash-schedules.mjs`(외부 변경, 사용자 확인).
- `GENERATION_EXECUTION_LEASE`를 켜면 제출 의도를 기록한 뒤 같은 작업의 유료 이미지 요청을 재전달로 반복하지 않는다. `GENERATION_OUTBOX_PUBLISH`도 켜면 신규 건은 outbox 발행기로 보낸다. [검증](../../docs/rebuild/common/sprint-J.md)과 `scripts/test-generation-delivery.cjs`를 확인한다. 재시도·DLQ를 바꾸면 `scripts/e2e-qstash-local.cjs`도 돌린다.
- 기존 직접 발행 모드에서 새 생성 라우트는 `queue.enqueue`를 직접 부르지 말고 `dispatchGeneration`을 쓴다(작업실은 요청 키를 다시 보내지 않으므로, 남겨 둔 `queued` 작업은 복구되지 않고 사용자를 막는다). 예외: 재시도 라우트는 같은 키 재전송으로 다시 보내는 설계라 그대로 둔다.
- 테스트: `scripts/test-qstash-jobs.cjs`, `test-reaper-timeout.cjs`, `test-job-dispatch.cjs`.
