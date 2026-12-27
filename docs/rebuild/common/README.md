# 공통 설계·운영

[통합 검수 안내](sprint-review.md) · [테스트별 결과](sprint-coverage.csv) · [Sentry](sprint-A.md) · [성능](sprint-DI.md) · [성능 기준선](sprint-perf-baseline.md) · [큐 복구](sprint-J.md)

여러 기능이 공유하는 아키텍처, 배포, 성능 측정과 운영 과제를 모았다. 측정 기록은 작성 당시의 환경·입력 조건을 함께 읽는다.

| 문서 | 상태 |
| --- | --- |
| [변수로 보는 테스트 조건](test-conditions.md) · [DB 변수 전체 색인](test-variable-index.md) · [테스트 목록과 형식](test-catalog.md) | 현행 · 변수 재사용 패턴, 연결, 행동별 변화와 전체 테스트 구성 |
| [차감 반환](sprint-B.md) · [권한과 동의](sprint-CH.md) · [결제 조건](sprint-EF.md) · [정리 후보](sprint-L.md) · [독립 수용 테스트](sprint-independent.md) · [디자인](sprint-G.md) · [AI 품질](sprint-K.md) | 2026-12-18 로컬 검수 |
| [7개 차수별 복잡도와 세션 인계](2026-12-17-session-handoff.md) | 병렬 작업 배정안 |
| [P0~P2 스프린트 사전 조사](2026-12-17-sprint-research.md) | 스프린트 사전 조사 · 구현 전 |
| [생성 큐와 크레딧 반환 설계](2026-12-17-queue-refund.md) | 스프린트 사전 조사 · 구현 전 |
| [격리 DB에서 재현한 생성 실패와 이용권 지급 차이](2026-12-17-credit-baseline.md) | 격리 DB 재현 결과 |
| [권한·개인정보 보호 회귀 테스트 계획](2026-12-16-security-test-plan.md) | 스프린트 사전 조사 · 구현 전 |
| [P1 기존 화면과 핵심 기능의 품질 검증 계획](2026-12-16-quality-research.md) | 스프린트 사전 조사 · 구현 전 |
| [정책 중앙화와 운영 검증 사전 조사](2026-12-16-policy-research.md) | 스프린트 사전 조사 · 구현 전 |
| [성능 최적화 사전 조사와 전후 측정](2026-12-16-performance-research.md) | 스프린트 사전 조사 · 구현 전 |
| [코드 정리 후보와 변경 이력](2026-12-16-cleanup-research.md) | 스프린트 사전 조사 · 구현 전 |
| [현행 코드와 계획·TODO 대조](2026-12-16-code-doc-audit.md) | 우선순위·코드 근거·검증 조건 |
| [운영 정책 값을 DB에서 바꾸기](2026-12-27-service-policy.md) | 로컬 검증 · 값의 위치, 바꾸는 법, 바꾸기 전 확인할 것 |
| [운영 규칙과 실행 조건의 중앙화](2026-12-08-policy-centralization.md) | 코드 조사 · 현황과 단계별 계획 |
| [사용자 행동 추적 목록](2026-12-08-user-behavior-tracking.md) | 현행 코드 · Mixpanel 이벤트와 Supabase 집계 범위, 추가 계측 항목 |
| [이미지 생성·작업실·창작마당 QA와 수정 요구사항](2026-12-05-ai-qa-backlog.md) | 구현 완료 · 12개 항목의 수정 전 동작, 병렬 검증 근거와 수용 기준 |
| [클릭툰 AI 기능 통합 품질 개선 로드맵](2026-12-04-ai-quality-roadmap.md) | 요구사항 초안 · 캐릭터 등록, 사진 자세 가져오기, 포즈 이미지 생성의 기대효과와 도입 단계 |
| [클릭툰 AI 생성 아키텍처와 성능 측정 기준](architecture-presentation-2026-11-30.md) | 현행 자료 · 작성 당시 측정 |
| [글꼴 · 이미지 · 3D 자산 이용권 (2026-11-27)](asset-licenses.md) | 현행 |
| [Cloudflare 리빌드 배포 상태](cloudflare-deployment-status.md) | 기록 당시의 배포·검증 이력 |
| [리빌드 성능 기준선과 실험 기록](performance-baseline-2026-11-30.md) | 현행 자료 · 작성 당시 측정 |
| [클릭툰 리빌드 성능 개선 경력카드](performance-career-cards.md) | 현행 자료 · 작성 당시 측정 |
| [11월 26일 요청 — 검토와 결정 (2026-11-27)](request-2026-11-26-decisions.md) | 현행 |
| [상세 작업 기록](todo-details.md) | 현행 |
| [기능·데이터 카드](../feature-and-data-cards.md) | 이벤트 목록은 분석 테스트가 확인한다. 나머지는 과거 기획이다. |

- [실패 안내 문구와 개발 로그](2026-12-08-failure-copy-and-logs.md) — 사용자 문구의 단일 출처와 실패 로그 찾는 법
