# 포즈 편집기·리그

작업실은 새 리그의 54개 관절, Q/W/E 모드, 손·발 고정과 해석 IK를 지원한다. 캔버스에는 관절 점과 선택한 관절의 회전 링을 표시한다. 모바일은 캔버스 아래 패널까지 한 열로 스크롤한다. 관절 제한은 리그의 조작 범위이며 데이터셋의 자동 생성 샘플은 검토가 필요하다.

[관련 코드와 적용 규칙](../../../../lib/pose/AGENTS.md) · [전체 문서 색인](../../README.md)

## 설계·이력·검증

- [머리와 목의 추가 회전 QA](../../common/2026-12-05-ai-qa-backlog.md#qa-07-고개-들기와-머리목의-추가-회전) — 요구사항과 검수 기준
- [QA-07 머리 회전의 목 연동](2026-12-05-qa-07-neck-chain.md) — 한계를 넘는 회전을 목 관절에 나눠 좌우 ±30° → ±90°
- [3D 마네킹 조작 개선 분석](2026-12-08-pose-manipulation-analysis.md) — 개발 전달 v1.1의 코드 대조, 리그 차이, 단계별 계획, 0~10단계 구현과 모바일 하단 시트 미도입 결정, 툴팁 변경 이력. 11.4절에 실기기·리그 검수와 사진 자세 범위 확대 과제가 남아 있다
- [신규 리그 이미지·포즈 데이터셋 검증 원칙](pose-dataset-quality-policy.md)
- [신규 리그 조작 명령과 한계](ultimate-rig-interaction-commands.md)
- [Ultimate Bony 편집 범위와 사진 자세의 차이](ultimate-rig-joint-limits.md)
- [신규 리그 관절 연구 데이터 사용법](ultimate-rig-research-map-guide.md)
- [ultimate-rig-research-map.json](ultimate-rig-research-map.json)
- [작업실 로딩·렌더링 측정](../../common/performance-baseline-2026-11-30.md)
- [작업실 화면 검증 상세](../../common/todo-details.md#화면-테스트-로컬-qstash_devtrue)
