# components/legal/ — 약관 렌더러 · 동의

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`policy-document`(섹션 배열 → 문서, 표 지원), `agreement-fields`(가입·동의 체크박스), `cookie-settings-button`.

## 규칙
- 필수 동의 항목은 `lib/legal/agreements.ts`가 정한다. 체크박스는 기본 해제.
- 에이전트가 사용자를 대신해 체크하지 않는다(테스트 포함).
