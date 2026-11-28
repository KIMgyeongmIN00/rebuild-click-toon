# app/api/jobs/ — QStash 작업 엔드포인트

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 라우트 | 하는 일 |
| --- | --- |
| `run/` | QStash가 생성 1건을 실행하라고 호출 → `runGeneration`(`lib/generation/run.ts`) |
| `reap/` | 스케줄 호출. 오래 멈춘 생성을 실패 처리하고 크레딧 반환 |

## 규칙
- 첫 줄에서 `verifyQstashRequest`(서명·본문·URL) 검증. 실패하면 401, 아무것도 쓰지 않는다.
- 바디는 `generationId`만. 모든 입력은 `generations` 행에서 읽는다.
- 같은 메시지가 두 번 와도 안전해야 한다(`lib/generation/finalize.ts`의 멱등 전이).
- 재시도 1회, 시도당 15분(`lib/jobs/qstash.ts`). 긴 작업을 추가하면 이 한도 안인지 확인.
