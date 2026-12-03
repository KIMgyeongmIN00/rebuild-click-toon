# lib/generation/ — 생성 실행

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
| `run.ts` | `runGeneration`: 레퍼런스 다운로드 → `buildPrompt` → 어댑터 → `results` 저장. `loadStyleImage`(`public/styles/ref`를 APP_URL로 10초 제한 fetch, 실패해도 진행) |
| `finalize.ts` | 상태 전이. 비종료 상태에서만 진행(멱등), 실패 시 `credit_refund` |
| `characters.ts`, `figures.ts` | 장면에서 캐릭터 순서·피규어 정보 추출. 순서가 `[IMAGE 1..N]` |
| `usage.ts`, `estimated-cost.ts`, `provider-audit.ts` | 모델이 보고한 토큰, 추정 원가, 감사 기록(검증된 메타만) |
| `image-format.ts` | 확장자는 응답 MIME으로 결정 |

## 흐름 (전체)
요청 `app/api/generate` → `enqueue_metered_generation` → QStash(`lib/jobs`) → `app/api/jobs/run` → `runGeneration` → finalize. 멈춘 작업은 `app/api/jobs/reap`. 품질 재시도 `enqueue_quality_retry`(한도 `docs/rebuild/features/generation/generation-limits.md`).

## 규칙
- 원가 감각: gpt-image-2 high 1회 ≈ 143원, 포즈 생성 1회 매출(20크레딧)은 약 540~710원. `estimated-cost.ts` 단가는 공개 표준 요금 기준 추정치이며 청구서가 아니다. 단가를 바꾸면 날짜와 출처를 주석에 적는다.
- 워커는 `generationId`만 받고, 입력은 `generations` 행에 저장된 값으로만 실행한다.
- 옛 생성 기록(스타일 ID, background 없음)도 다시 읽혀야 한다.
- 실제 모델 호출 테스트는 비용이 든다 — 실행 전 사용자 확인, 결과는 `docs/rebuild/features/generation/verification/<날짜>-<주제>/`에 보관한다. 생성 품질 코드를 변경하면 [AI 품질 고도화](../../docs/rebuild/ai-refinement.md)와 [생성 검증 기록](../../docs/rebuild/features/generation/README.md)을 함께 갱신한다.
