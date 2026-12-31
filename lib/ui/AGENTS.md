# lib/ui/ — 에러 문구 · UI 훅

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`friendly-error.ts`(서버 에러 코드 → 사용자 문구, `FRIENDLY`, `friendlyMessage`, `friendlyResponseError`), `service-survey.ts`(만족도 조사 점수·이유 id와 요청 형식, id는 추가만), `selected.ts`(선택 상태 모양 `choiceCard`·`choice`·`chip`), `use-dialog-focus.ts`, `undo-history.ts`·`use-undo-history.ts`(상한 80단계, 400ms 묶음, `hold(true/false)`로 제스처 하나 = 한 단계, 비교 함수 옵션 — 작업실은 `{pose, pins}`를 참조로 비교), `use-hydrated.ts`, `use-near-end.ts`(화면 아래 감시 요소가 가까워지면 다음 페이지 요청 — 무한 스크롤), `image-file.ts`(끌어 놓기·붙여넣기에서 첫 이미지 파일), `download-image.ts`(결과 이미지 PNG 내려받기·파일 이름 — 작업실·내 작품 공용), `save-to-folder.ts`(고른 폴더에 여러 파일을 바로 저장, 있는 파일은 건너뜀 — 관리자 이미지), `unload-guard.ts`·`use-unload-guard.ts`(브라우저 이탈 확인 — 접수 전 생성 요청 구간에만, QA-08), `generation-confirm.ts`(생성 전 확인 창 문구), `with-timeout.ts`(닫을 수 없는 대기 화면의 요청 제한 시간), `result-feedback.ts`(결과 평가 값·아쉬운 이유·문구·요청 스키마, 평가 창 빈도 `FEEDBACK_PROMPT_EVERY`, 사진 분석 피드백 ID 헤더 이름).

## 규칙
- 새 서버 에러 코드는 여기에 존댓말 한 줄 문구를 추가. 영문·내부 코드를 화면에 내보내지 않는다.
- 테스트: `scripts/test-friendly-error.cjs`, `test-undo-history.cjs`, `test-download-image.cjs`, `test-unload-guard.cjs`, `test-confirm-and-wait.cjs`.

- 실패 문구는 `friendly-error.ts`에만 쓴다. API 라우트도 여기서 가져온다. 서버 응답을 화면에 보일 때는 `serverMessage`를 쓴다. 기준은 [실패 안내 문구와 개발 로그](../../docs/rebuild/common/2026-12-08-failure-copy-and-logs.md).
