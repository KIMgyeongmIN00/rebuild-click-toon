# AI 이미지 생성

캐릭터 컨셉과 마네킹 포즈 이미지를 생성한다. 생성 제한과 큐 장애 복구 절차가 있으며, 몸 방향과 일부 스타일 재현을 추가 검증한다.

[관련 코드와 적용 규칙](../../../../lib/generation/AGENTS.md) · [전체 문서 색인](../../README.md)

## 설계·이력·검증

- [생성 빈도와 품질 재시도](generation-limits.md)
- [상세 작업 기록](todo-details.md)
- [컨셉 어댑터 결과와 당시 검증 범위](verification/2026-11-10/report.md)
- [스타일별 생성물·프롬프트·토큰 비교](verification/2026-11-28-styles/README.md)
- [반복 평가할 사례 목록](../../ai-test-results/quality-matrix.json)
- [검증 설계와 과거 운영 체크리스트](verification/README.md)
- [큐 발행 실패 사건 기록](incidents/2026-12-02-stuck-generation.md)
- [생성 멈춤 대응 런북](incidents/runbook-generation-stuck.md)
- [생성·결제·큐의 공통 아키텍처](../../common/architecture-presentation-2026-11-30.md)
- [AI 품질 진행도](../../ai-refinement.md)

- [성능·큐 발행 보장](../../common/todo-details.md#성능-측정아키텍처)
- [컨셉 생성 상태·2인 자세·비율 후속 작업](../../common/todo-details.md#남은-개선)
