# supabase/migrations/ — 초기 마이그레이션 체인

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`0001`~`0016`. `0015`(자세 저장·피드)·`0016`(공개 결과·피드)은 운영 DB에 적용됨(`docs/rebuild/features/feed/db-design-2026-11-23.md`).

## 규칙
- **새 파일을 추가하지 않는다.** 새 변경은 `../bootstrap/`.
- `bootstrap/0001`과 섞어 실행하지 않는다. 기존 파일은 기록용.
