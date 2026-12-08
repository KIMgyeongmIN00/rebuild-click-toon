# 포즈 편집기·리그

마네킹의 관절 제한, 조작 명령과 데이터셋 검증 기준을 관리한다. 관절 제한은 리그의 조작 범위이며 데이터셋의 자동 생성 샘플은 검토가 필요하다.

[관련 코드와 적용 규칙](../../../../lib/pose/AGENTS.md) · [전체 문서 색인](../../README.md)

## 설계·이력·검증

- [머리와 목의 추가 회전 QA](../../common/2026-12-05-ai-qa-backlog.md#qa-07-고개-들기와-머리목의-추가-회전) — 요구사항과 검수 기준
- [QA-07 머리 회전의 목 연동](2026-12-05-qa-07-neck-chain.md) — 한계를 넘는 회전을 목 관절에 나눠 좌우 ±30° → ±90°
- [3D 마네킹 조작 개선 분석](2026-12-08-pose-manipulation-analysis.md) — 개발 전달 v1.1의 코드 대조, 리그 차이, 단계별 계획, 결정과 1차(0~4단계) 구현 기록
- [신규 리그 이미지·포즈 데이터셋 검증 원칙](pose-dataset-quality-policy.md)
- [신규 리그 조작 명령과 한계](ultimate-rig-interaction-commands.md)
- [Ultimate Bony 리그 관절 제한 초안](ultimate-rig-joint-limits.md)
- [신규 리그 관절 연구 데이터 사용법](ultimate-rig-research-map-guide.md)
- [ultimate-rig-research-map.json](ultimate-rig-research-map.json)
- [작업실 로딩·렌더링 측정](../../common/performance-baseline-2026-11-30.md)
- [작업실 화면 검증 상세](../../common/todo-details.md#화면-테스트-로컬-qstash_devtrue)
