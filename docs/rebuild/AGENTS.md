# docs/rebuild/ — 설계 · 결정 · 현황

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

## 상태표
| 상태 | 문서 |
| --- | --- |
| 현행 | `todo-2026-11-23.md`(남은 일), `architecture-presentation-2026-11-30.md`, `performance-baseline-2026-11-30.md`, `performance-career-cards.md`, `payapp-setup.md`, `generation-limits.md`, `request-2026-11-26-decisions.md`, `db-design-2026-11-23.md`, `asset-licenses.md`, `cloudflare-deployment-status.md`, `ultimate-rig-*.md`, `pose-dataset-quality-policy.md`, `ai-test-results/` |
| 일부 낡음 | `confirmed-product-decisions.md`(11-05, 이후 요청 문서 우선), `beta-database-erd.md`(0001 기준), `reference-image-pose-design.md`(11-08 초안) |
| 과거 — 배경으로만 | `README.md`, `representative-planning-questionnaire.md`, `rebuild-execution-plan-2026-11-08.md`, `implementation-status.md`, `feature-and-data-cards.md`, `infrastructure-checklist.md`, `backend-routing.md`, `new-database-preflight.md`, `future-features.md`, `partner-setup-prompt.md` |
| 루트 `DESIGN.md`로 대체 | `design-system-architecture.md`, `design-system-foundation.md`, `color-direction-report.md`, `design-tools-and-agent-skills.md` |

## 규칙
- 과거 문서는 지시로 따르지 않는다. 새 결정이 옛 문서를 덮으면 이 표를 고친다.
- 생성 품질 확인 기록은 `ai-test-results/<날짜>-<주제>/`(입력·결과·run.json·README).
- `todo-2026-11-23.md`는 끝난 일을 `[x]`로, 새 일은 섹션 제목에 날짜를 붙여 추가.
