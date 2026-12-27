# 클릭툰 리빌드 문서 색인

[통합 검수 안내](common/sprint-review.md) · [테스트별 결과](common/sprint-coverage.csv) · [Sentry](common/sprint-A.md) · [성능](common/sprint-DI.md) · [큐 복구](common/sprint-J.md) · [큐 재시도·DLQ 확인](common/2026-12-27-qstash-recovery-check.md)

스프린트 검증 기록 — [차감 반환](common/sprint-B.md) · [권한과 동의](common/sprint-CH.md) · [결제 조건](common/sprint-EF.md) · [정리 후보](common/sprint-L.md) · [독립 수용 테스트](common/sprint-independent.md) · [디자인](common/sprint-G.md) · [AI 품질](common/sprint-K.md)

[7개 차수별 복잡도와 세션 인계](common/2026-12-17-session-handoff.md) · 병렬 시작 조건과 작업별 검증 범위

[이번 스프린트 P0~P2 사전 조사](common/2026-12-17-sprint-research.md) · 큐와 반환, 개인정보 보호, 품질, 성능, 정책, 코드 정리의 변경 전 근거와 검증 순서

[Spring API와 Next.js 개인화 SSR 전환 계획](../refactor/README.md) · 설계 제안

작업할 기능에서 현행 설계, 개선 이력, 검증 자료와 관련 코드를 찾는다. 남은 일의 우선순위와 진행 상태는 [전체 TODO](todo.md), AI 품질의 현재 수준과 마지막 갱신일은 [AI 품질 고도화](ai-refinement.md)에 모았다.

| 기능 | 현재 상태와 기록 범위 |
| --- | --- |
| [포즈 편집기·리그](features/pose-editor/README.md) | 마네킹의 관절 제한, 조작 명령과 데이터셋 검증 기준을 관리한다. 관절 제한은 리그의 조작 범위이며 데이터셋의 자동 생성 샘플은 검토가 필요하다. |
| [사진에서 자세 가져오기](features/photo-pose/README.md) | 사진에서 추정한 인물과 카메라를 작업실에 적용한다. 생성 이미지의 수정 전후 구도는 비교했고 사용자 촬영 사진 확인이 남았다. |
| [AI 이미지 생성](features/generation/README.md) | 캐릭터 컨셉과 마네킹 포즈 이미지를 생성한다. 생성 제한과 큐 장애 복구 절차가 있으며, 몸 방향과 일부 스타일 재현을 추가 검증한다. |
| [이미지 검색과 R2 이전](features/rag/README.md) | 작업실 생성용 시각 RAG는 운영에서 활성화되었다(2026-12-09 사용자 확인). [사진 포즈 예시 검색](features/photo-pose/2026-12-08-pose-example-rag-plan.md)은 운영에서 켰고 품질은 미검증이다. |
| [결제·크레딧](features/payments/README.md) | PayApp 주문과 이용권을 관리한다. 결제·차감은 서버가 판단하며 화면의 이용권 상수와 DB 사이의 일치 검토가 남았다. |
| [피드·갤러리](features/feed/README.md) | 자세 저장과 공개 결과·인기 포즈 데이터를 다룬다. 승인·적용한 DB 설계와 이미지 전송량 후속 작업을 함께 본다. |
| [검색·브랜드 도메인](features/seo/README.md) | 앱 메타데이터와 사이트맵을 제공한다. 검색엔진 등록과 브랜드 도메인 랜딩은 [전체 TODO](todo.md)의 P3에서 다룬다. |
| [캐릭터](features/characters/README.md) | 캐릭터 등록·상세 화면과 시작용 캐릭터를 관리한다. 상세 화면의 생성 갤러리에서 이미지가 깨지는 사례는 원인 확인이 남았다. |
| [디자인 시스템](features/design-system/README.md) | 색·모양·정렬·선택 상태는 적용 완료, 표시용 이미지가 남았다. [현행 값과 목표](../../DESIGN.md#9-개편-적용-현황)를 대조한다. |

## 여러 기능이 공유하는 자료

- [현행 코드와 계획·TODO 대조](common/2026-12-16-code-doc-audit.md) — 환불·이미지 공개 범위·이용권·AI 설정의 차이와 검증 조건을 정리했다.

- [운영 규칙과 실행 조건의 중앙화](common/2026-12-08-policy-centralization.md) — 현재 기준 위치와 분산된 정책, 정리 계획을 기록한다.
- [사용자 행동 추적 목록](common/2026-12-08-user-behavior-tracking.md) — Mixpanel의 이벤트와 Supabase에서 볼 수 있는 행동을 정리한다.
- [이미지 생성·작업실·창작마당 QA와 수정 요구사항](common/2026-12-05-ai-qa-backlog.md) — 12개 요청의 코드 근거, 수정 순서, 남은 검수를 기록한다.
- [클릭툰 AI 기능 통합 품질 개선 로드맵](common/2026-12-04-ai-quality-roadmap.md) — 세 AI 기능의 데이터 활용, 기대효과, 도입 순서와 검증 지표를 담은 요구사항 초안이다.
- [클릭툰 AI 생성 아키텍처와 성능 측정 기준](common/architecture-presentation-2026-11-30.md) — 생성 요청부터 결제·작업 큐·완료까지의 경계와 발표 근거를 설명한다.
- [글꼴 · 이미지 · 3D 자산 이용권 (2026-11-27)](common/asset-licenses.md) — 사용 중인 글꼴·이미지·모델과 추가 확인할 라이선스를 기록한다.
- [Cloudflare 리빌드 배포 상태](common/cloudflare-deployment-status.md) — 기록 당시 Worker 구성과 배포 확인 범위를 담았다.
- [리빌드 성능 기준선과 실험 기록](common/performance-baseline-2026-11-30.md) — 로컬 빌드에서 반복 측정한 화면별 성능과 실험 조건을 남겼다.
- [클릭툰 리빌드 성능 개선 경력카드](common/performance-career-cards.md) — 측정 결과를 경력·발표용으로 발췌한 초안이며 원 측정 기록에 연결한다.
- [11월 26일 요청 — 검토와 결정 (2026-11-27)](common/request-2026-11-26-decisions.md) — 11월 요청의 기능별 반영 범위와 결정 사항을 모았다.
- [상세 작업 기록](common/todo-details.md) — 여러 기능에 걸친 성능·운영·보안·화면 검증의 상세 체크리스트다.
- [기능·데이터 카드](feature-and-data-cards.md) — 이벤트 목록은 분석 테스트의 확인 대상이며 나머지 기획은 과거 기록이다.

[공통 자료 상태표](common/README.md) · [일부 낡은 기획과 대체된 과거 문서](archive/README.md) · [이전 의사결정 색인](archive/planning-index.md) · [문서 갱신 규칙](AGENTS.md)
