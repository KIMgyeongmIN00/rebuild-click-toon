# 캐릭터

캐릭터 등록·상세 화면과 시작용 캐릭터를 관리한다. 상세 화면의 생성 갤러리에서 이미지가 깨지는 사례는 원인 확인이 남았다.

[관련 코드와 적용 규칙](../../../../components/characters/AGENTS.md) · [전체 문서 색인](../../README.md)

## 체형과 컨셉아트

적은 날: 2026-12-16

[캐릭터 입력 폼](../../../../components/characters/character-form.tsx)에서 등신(2~12), 체형, 체형 메모를 입력할 수 있다. [저장 형식](../../../../types/character.ts)은 체형 다섯 종류를 지원한다. [체형 다양화 요청](../../common/2026-12-08-request-checklist.md#기획-구체화-후-진행)은 추가할 범위가 정해지지 않았다.

AI 컨셉아트 진행 상태는 [신규 등록 페이지](../../../../app/%28app%29/characters/new/page.tsx)가 관리한다. 다른 페이지에서도 진행 상태를 확인할 수 있도록 전역으로 옮기는 작업은 [공통 TODO](../../common/todo-details.md)에 남아 있다.

## 설계·이력·검증

- [캐릭터 상세 화면 검증](../../common/todo-details.md#화면-테스트-로컬-qstash_devtrue)
- [등록 이미지 기반 컨셉 어댑터 검증](../generation/verification/2026-11-10/report.md)
- [시작용 이미지 이용권](../../common/asset-licenses.md)
- [AI 기능 통합 품질 개선 로드맵](../../common/2026-12-04-ai-quality-roadmap.md) — 캐릭터 외형과 시점별 레퍼런스를 등록·생성에 활용하는 요구사항 초안

캐릭터 직접 등록과 컨셉아트 등록의 허용 형식(PNG·JPEG·WebP)과 10 MiB 한도는 `lib/storage/character-upload.ts`에서 공유한다.
