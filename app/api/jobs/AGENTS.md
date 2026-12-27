# app/api/jobs/ — QStash 작업 엔드포인트

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 라우트 | 하는 일 |
| --- | --- |
| `run/` | QStash가 생성 1건을 실행하라고 호출 → `runGeneration`(`lib/generation/run.ts`) |
| [publish/](publish/AGENTS.md) | 서명된 주기 호출로 멈춘 실행을 정리하고 발행 대기 행을 처리 |
| [failed/](failed/AGENTS.md) | 실패 콜백의 메시지 ID 대사. 직접 반환하지 않음 |
| `reap/` | 10분마다 스케줄 호출. DB에서 `queued` 20분, `processing` 150분 경과 후보를 읽는다. 결과·활성 임대를 제외하고 건별로 `fail_generation_atomic`에서 재검사 후 실패와 반환을 함께 확정한다. 회원 탈퇴 후 남은 파일 큐도 처리한다. `RAG_AUTO_INDEX=true`이면 `after()`에서 자동 색인 작업을 발행하고 벡터 공개 범위를 맞춘다(`lib/rag/index-queue.ts`) |
| `index/` | 자동 색인 작업 1건(`{ jobId }`). 스위치가 꺼져 있으면 작업을 남겨 두고 200. 서명 검증 뒤에는 항상 2xx(QStash 재시도 0, 재시도는 작업 행이 관리). 생성 행·크레딧은 건드리지 않는다(`lib/rag/index-job.ts`) |
| `pose-example/` | 같은 작품의 포즈 예시 작업 1건(`{ jobId }`, 0020). `index/`와 같은 규칙이며 작업 행·시도·일일 상한이 따로라 두 단계가 서로의 유료 호출을 반복시키지 않는다(`lib/rag/pose-example-index.ts`). reap도 별도 `after()`로 발행한다 |

## 규칙
- 첫 줄에서 `verifyQstashRequest`(서명·본문·URL) 검증. 실패하면 401, 아무것도 쓰지 않는다.
- `run/` 바디는 `generationId`만. 모든 입력은 `generations` 행에서 읽는다.
- 같은 메시지가 두 번 와도 안전해야 한다(`lib/generation/finalize.ts`의 멱등 전이).
- 임대 모드에서는 유료 요청을 제출하기 전의 실패만 재실행한다. 반환 기록 실패는 500으로 응답한다.
- 재시도 1회(outbox 발행은 3회), 시도당 15분(`lib/jobs/qstash.ts`). 긴 작업을 추가하면 이 한도 안인지 확인.
- 정상 작업은 전달 몇 초 안에 `processing`이 된다. 20분 넘게 `queued`면 발행·전달 내역을 점검한다(2026-12-02 실제 사례: DB 커밋 후 발행 실패로 사용자가 "이미 생성 중"에 막힘).
- 운영 로그: Workers Logs(`wrangler.jsonc` `observability`, 며칠 보관). QStash 전달 기록은 Upstash us-east-1 계정의 Logs.
- 생성이 멈췄을 때: [런북](../../../docs/rebuild/features/generation/incidents/runbook-generation-stuck.md), `node scripts/diagnose-generation.mjs`.
