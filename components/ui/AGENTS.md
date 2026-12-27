# components/ui/ — 공통 프리미티브

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`button`(`Button`·`ButtonLink`), `choice-button`(고르는 버튼), `empty-state`(빈 화면), `card`, `input`, `label`, `textarea`. shadcn 방식(cva + `cn`). variant와 쓰임은 [DESIGN.md 3장](../../DESIGN.md#3-컴포넌트-규칙).
`confirm-dialog` — 브라우저 `confirm` 대신 쓰는 확인 창. `const { confirm, dialog } = useConfirm()` 후 `{dialog}`를 렌더하고 `await confirm({ title, description, confirmLabel, tone })`.

## 규칙
- 선택 상태는 `lib/ui/selected.ts`, 색은 `app/globals.css` 토큰만. 직접 색을 쓰면 `scripts/test-design-system.cjs`가 실패한다.
- 새 UI는 여기부터 재사용. 비슷한 컴포넌트를 새로 만들지 않고 variant를 추가한다.
- 값은 DESIGN.md의 토큰·크기·포커스 규칙을 따른다.
- 바꾸면 전 화면 영향 — `grep -r "components/ui/<이름>"`으로 쓰는 곳을 확인하고 PC·390px에서 본다.
