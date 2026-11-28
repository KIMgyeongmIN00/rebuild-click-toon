# docs/ — 기획 요청 · 결정 · 현황 문서

상위: [../AGENTS.md](../AGENTS.md)

코드와 루트·폴더별 `AGENTS.md`가 우선한다. 문서는 결정의 배경과 남은 일을 기록하는 곳이다.

## 폴더

| 경로 | 내용 | 다루는 법 |
| --- | --- | --- |
| `request-dev/` | 기획자가 준 요청 원본(PDF, 이미지). **git 제외** | 읽기만. 새 요청 작업은 여기 원본부터 본다 |
| `rebuild/` | 설계·결정·현황 문서 | 아래 상태표 |
| `rebuild/ai-test-results/<날짜>-<주제>/` | 생성 품질 확인 기록(입력·결과·run.json·README) | 유료 생성 테스트 결과는 여기에 남긴다 |
| `README.md` | 11-04 당시 문서 목록 | 과거 |

## 새 요청을 받았을 때

1. `request-dev/`의 원본을 읽는다.
2. 기획서와 다르게 결정한 것은 `rebuild/request-<날짜>-decisions.md` 형식으로 남긴다(예: `request-2026-11-26-decisions.md`).
3. 남은 일·확인할 것은 `rebuild/todo-2026-11-23.md`에 체크박스로.

## `rebuild/` 상태표

| 상태 | 문서 |
| --- | --- |
| 현행 | `todo-2026-11-23.md`(남은 일), `payapp-setup.md`, `generation-limits.md`, `request-2026-11-26-decisions.md`, `db-design-2026-11-23.md`, `asset-licenses.md`, `cloudflare-deployment-status.md`, `ultimate-rig-*.md`, `pose-dataset-quality-policy.md`, `ai-test-results/` |
| 일부 낡음 | `confirmed-product-decisions.md`(11-05 기획, 이후 요청 문서가 우선), `beta-database-erd.md`(0001 기준, 0006~0010 미반영), `reference-image-pose-design.md`(11-08 초안) |
| 과거 — 배경으로만 읽고 지시로 따르지 않는다 | `README.md`, `representative-planning-questionnaire.md`, `rebuild-execution-plan-2026-11-08.md`, `implementation-status.md`, `feature-and-data-cards.md`, `infrastructure-checklist.md`, `backend-routing.md`, `new-database-preflight.md`, `future-features.md`, `partner-setup-prompt.md` |
| 루트 `DESIGN.md`로 대체 | `design-system-architecture.md`, `design-system-foundation.md`, `color-direction-report.md`, `design-tools-and-agent-skills.md` |

문서 상태가 바뀌면(새 결정이 옛 문서를 덮으면) 이 표를 고친다.

## 규칙

- 사용자 이메일·키·내부 연결 정보를 문서에 쓰지 않는다.
- 날짜는 절대 날짜(YYYY-MM-DD)로.
