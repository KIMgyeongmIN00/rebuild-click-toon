# AI 이미지 생성

캐릭터 컨셉과 마네킹 포즈 이미지를 생성한다. 생성 제한과 큐 장애 복구 절차가 있으며, 몸 방향과 일부 스타일 재현을 추가 검증한다.

[관련 코드와 적용 규칙](../../../../lib/generation/AGENTS.md) · [전체 문서 색인](../../README.md)

## 설계·이력·검증

- [반환 원자성](../../common/sprint-B.md) · [실행 임대와 발행 복구](../../common/sprint-J.md) · [분석과 생성의 품질 평가](../../common/sprint-K.md)

- [생성 큐와 크레딧 반환 설계](../../common/2026-12-17-queue-refund.md) — 현재 실패 경로, QStash의 전달 범위와 장애 시험 계획

- [AI 호출 통합 로그](2026-12-08-ai-call-tracking.md) — Supabase 단일 장부, 입력·출력 메타데이터, 비용 집계와 관리자 조회
- [이미지 생성·작업실 QA](../../common/2026-12-05-ai-qa-backlog.md#qa-항목) — 생성 전 분석, 프롬프트와 출력 프레임, 내 작품 이어하기의 요구사항과 검수 기준
- [QA-01 캡처 카메라·신체 지점·출력 크기](2026-12-05-qa-01-camera-snapshot.md) — 생성 입력에 실제 캡처 카메라를 저장하고 출력 비율 오차를 0%로 맞춘 기록
- [QA-11 프롬프트 구도·명암·동일 캐릭터 2체](2026-12-05-qa-11-prompt-directives.md) — 216개 프롬프트로 측정한 모순 지시 제거와 반신·전신 구분
- [QA-01·QA-11 실제 생성 전후 비교](verification/2026-12-05-qa-01-11/README.md) — 새 출력 크기 수락, 반신 크롭 유지, 같은 캐릭터 2체 수정과 남은 뒷모습 문제
- [QA-02 생성 전 장면 분석](2026-12-05-qa-02-pre-analysis.md) — 플래그로 켜는 분석 호출과 몸·머리 방향 힌트, 유료 비교에서 뒷모습 0/4 → 3/4
- [생성 전 분석 모드 A/B (off·facing·full)](verification/2026-12-06-pre-analysis-ab/README.md) — 실제 캡처 7장면 × 3모드, 실행마다 122개 항목 기록(`runs.jsonl`), 비교 페이지와 채점표
- [이미지 모델 비교 (gpt-image-2 · 2.6-sunburst · 2.6-flare)](verification/2026-12-06-image-model-2-6/README.md) — 같은 뒷모습 요청 1장씩, 864×1152 수락, 장당 257원 → 88원, sunburst 투명 배경
- [sunburst 기본 모델과 투명 배경 선택](2026-12-06-sunburst-transparent-option.md) — 기본 모델 전환, 배경 3택(자동·흰색·투명)과 API `background` 명시, 원가 항목
- [QA-12 작업실에서 이어하기](2026-12-05-qa-12-resume-workshop.md) — 소유자 전용 장면 복원 경로와 확인 모달
- [QA-04 공통 확인 모달과 프레임 밖 판정](2026-12-05-qa-04-app-confirm-dialog.md) — 브라우저 확인창 대체와 신체 지점 기반 경고
- [QA-08 접수 전 이탈 확인](2026-12-05-qa-08-unload-guard.md) — 작업 ID 접수 전 구간에만 켜는 이탈 경고 정책
- [QA-05 접힌 설정 요약 제거](2026-12-05-qa-05-drawer-summary.md)
- [포즈 기반 이미지 생성 정확도 개선 로드맵](2026-12-04-pose-accuracy-roadmap.md) — 입력과 출력 정합성, 자세 검색, 생성 전 분석, 생성 후 검증과 부분 크레딧 반환의 요구사항 초안
- [AI 기능 통합 품질 개선 로드맵](../../common/2026-12-04-ai-quality-roadmap.md) — 캐릭터 등록과 사진에서 가져온 자세를 생성에 연결하고 함께 검증하는 요구사항 초안
- [생성 빈도와 품질 재시도](generation-limits.md)
- [상세 작업 기록](todo-details.md)
- [컨셉 어댑터 결과와 당시 검증 범위](verification/2026-11-10/report.md)
- 내 그림체: 장면의 `drawingStyleId`가 가리키는 본인 그림을 STYLE REFERENCE로 보낸다. 작업 실행 전에 지웠으면 같은 장면의 기본 그림체로 그린다. 화면 규칙은 [components/my-styles](../../../../components/my-styles/AGENTS.md).
- [스타일별 생성물·프롬프트·토큰 비교](verification/2026-11-28-styles/README.md)
- [반복 평가할 사례 목록](../../ai-test-results/quality-matrix.json)
- [검증 설계와 과거 운영 체크리스트](verification/README.md)
- [큐 발행 실패 사건 기록](incidents/2026-12-02-stuck-generation.md)
- [생성 멈춤 대응 런북](incidents/runbook-generation-stuck.md)
- [생성·결제·큐의 공통 아키텍처](../../common/architecture-presentation-2026-11-30.md)
- [AI 품질 진행도](../../ai-refinement.md)

- [성능·큐 발행 보장](../../common/todo-details.md#성능-측정아키텍처)
- [컨셉 생성 상태·2인 자세·비율 후속 작업](../../common/todo-details.md#남은-개선)
