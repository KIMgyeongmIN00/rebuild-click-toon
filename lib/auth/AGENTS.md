# lib/auth/ — 관리자 판단

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`admin.ts` — `isAdmin(user)` = `app_metadata.role === "clicktoon_admin"`.

## 규칙
- 역할 이름은 하나. 부여는 Supabase에서 수동(사용자가 한다).
- 관리자 페이지·API 모두 이 함수를 호출한다.
