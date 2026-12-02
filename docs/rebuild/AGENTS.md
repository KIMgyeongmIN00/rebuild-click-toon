# docs/rebuild/ — 설계 · 결정 · 현황

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

## 하위 문서
- [incidents/AGENTS.md](./incidents/AGENTS.md) — 장애 기록(원인·분석·해결·대비책)과 런북
- [ai-test-results/2026-12-02-photo-camera/AGENTS.md](./ai-test-results/2026-12-02-photo-camera/AGENTS.md) — 사진 자세 카메라 검증 자료

## 상태표
| 상태 | 문서 |
| --- | --- |
| 현행 | `todo.md`(남은 일), `incidents/`(장애 기록·런북), `architecture-presentation-2026-11-30.md`, `performance-baseline-2026-11-30.md`, `performance-career-cards.md`, `payapp-setup.md`, `generation-limits.md`, `request-2026-11-26-decisions.md`, `db-design-2026-11-23.md`, `asset-licenses.md`, `cloudflare-deployment-status.md`, `ultimate-rig-*.md`, `pose-dataset-quality-policy.md`, `ai-test-results/`, `photo-pose-camera.md`(사진 자세 카메라 구도), `ai-refinement.md`(AI 품질 고도화 진행도) |
| 일부 낡음 | `confirmed-product-decisions.md`(11-05, 이후 요청 문서 우선), `beta-database-erd.md`(0001 기준), `reference-image-pose-design.md`(11-08 초안, 카메라 구도는 `photo-pose-camera.md`) |
| 과거 — 배경으로만 | `README.md`, `representative-planning-questionnaire.md`, `rebuild-execution-plan-2026-11-08.md`, `implementation-status.md`, `feature-and-data-cards.md`, `infrastructure-checklist.md`, `backend-routing.md`, `new-database-preflight.md`, `future-features.md`, `partner-setup-prompt.md` |
| 루트 `DESIGN.md`로 대체 | `design-system-architecture.md`, `design-system-foundation.md`, `color-direction-report.md`, `design-tools-and-agent-skills.md` |

## 규칙
- 과거 문서는 지시로 따르지 않는다. 새 결정이 옛 문서를 덮으면 이 표를 고친다.
- 생성 품질 확인 기록은 `ai-test-results/<날짜>-<주제>/`(입력·결과·run.json·README).
- AI 품질의 남은 차이와 진행도는 todo가 아니라 `ai-refinement.md`에 항목별로 기록한다.
- `ai-refinement.md`는 Git으로 관리하는 현행 기준 문서다. AI 기능 코드를 고치기 전에 해당 항목을 읽고, 고친 뒤 현재 수준·남은 차이·마지막 갱신일을 같은 변경(커밋)에서 갱신한다.
- `todo.md`는 끝난 일을 `[x]`로 표시한다. 제목(문서·섹션)에는 날짜를 넣지 않는다. 새 섹션은 제목 아래에 `적은 날: YYYY-MM-DD`를 쓰고, 기존 섹션에 다른 날 항목을 더하면 항목 끝에 `(YYYY-MM-DD 추가)`를 붙인다.
