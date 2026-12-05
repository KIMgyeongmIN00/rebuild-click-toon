# lib/ui/ — 에러 문구 · UI 훅

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`friendly-error.ts`(서버 에러 코드 → 사용자 문구, `FRIENDLY`, `friendlyMessage`, `friendlyResponseError`), `use-dialog-focus.ts`, `undo-history.ts`·`use-undo-history.ts`, `use-hydrated.ts`, `unload-guard.ts`·`use-unload-guard.ts`(브라우저 이탈 확인 — 접수 전 생성 요청 구간에만, QA-08).

## 규칙
- 새 서버 에러 코드는 여기에 존댓말 한 줄 문구를 추가. 영문·내부 코드를 화면에 내보내지 않는다.
- 테스트: `scripts/test-friendly-error.cjs`, `test-undo-history.cjs`, `test-unload-guard.cjs`.
