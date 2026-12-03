# supabase/ — DB

루트: [../AGENTS.md](../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

## 하위 문서
- [bootstrap/AGENTS.md](./bootstrap/AGENTS.md) — 현행 마이그레이션 체인과 변경 절차
- [migrations/AGENTS.md](./migrations/AGENTS.md) — 초기 체인(추가 금지)
- [templates/AGENTS.md](./templates/AGENTS.md) — Auth 메일 템플릿

## 규칙
- 연결 문자열·비밀번호를 출력하지 않는다.
- RPC 시그니처를 바꾸면 호출하는 라우트와 테스트를 같이 바꾼다(`grep -r 'rpc("<이름>"' app lib`).
- 스키마 설명 문서 `docs/rebuild/archive/beta-database-erd.md`는 0001 기준. 실제 기준은 SQL.
