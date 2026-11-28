# lib/jobs/ — 작업 큐

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
| `qstash.ts` | 큐 생성, `verifyQstashRequest`, 재시도 1회·시도당 15분, 경로 `/api/jobs/run`·`/api/jobs/reap` |
| `queue.ts` | `JobQueue` 계약(`{ generationId }`) |
| `demo.ts` | 시연 모드: `results/_demo/*`를 결과 경로로 복사 |

## 규칙
- Trigger.dev는 쓰지 않는다(삭제됨).
- 스케줄 등록은 `scripts/qstash-schedules.mjs`(외부 변경, 사용자 확인).
- 테스트: `scripts/test-qstash-jobs.cjs`, `test-reaper-timeout.cjs`.
