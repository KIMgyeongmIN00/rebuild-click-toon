# 사진에서 자세 가져오기

사진에서 추정한 인물과 카메라를 작업실에 적용한다. 생성 이미지의 수정 전후 구도는 비교했고 사용자 촬영 사진 확인이 남았다.

[관련 코드와 적용 규칙](../../../../app/api/reference-pose/AGENTS.md) · [전체 문서 색인](../../README.md)

## 설계·이력·검증

- 검색 활성화·실사진 품질 미검증 · [사진 포즈 분석의 유사 예시 RAG 계획](2026-12-08-pose-example-rag-plan.md) — 사진 의미에 맞는 검수된 포즈값을 검색해 추정에 전달하는 요구, 구현과 검증 기준

- [사진 적용과 생성의 카메라 QA](../../common/2026-12-05-ai-qa-backlog.md#qa-01-사진-분석-적용과-생성의-카메라-구도) — 사진 적용 직후부터 최종 생성까지의 프레이밍 검수 기준
- [사진 자세 카메라 개선 기록](refinement-log.md)
- [사진으로 가져온 자세의 카메라 구도](photo-pose-camera.md)
- 일부 낡음 · [레퍼런스 이미지 → 3D 포즈 동기화 설계 초안](reference-image-pose-design.md)
- [AI 품질 진행도](../../ai-refinement.md)
- [AI 기능 통합 품질 개선 로드맵](../../common/2026-12-04-ai-quality-roadmap.md) — 사진 분석에서 자세 데이터맵과 유사 예시를 활용하는 요구사항 초안
- [사진별 입력·앵커·수정 전후 렌더](verification/2026-12-02-photo-camera/README.md)
- [작업실 리그](../pose-editor/README.md)

- [다인 사진 등 화면 검증](../../common/todo-details.md#화면-테스트-로컬-qstash_devtrue)
