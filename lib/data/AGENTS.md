# lib/data/ — 화면 공유 쿼리

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`queries.ts` — TanStack Query 키와 fetch(`charactersQuery`, `galleryQuery`, `quotaQuery` 등), 원장 항목 타입(`LedgerEntry`).

## 규칙
- 같은 데이터는 같은 키로. 쓰기 후에는 해당 키를 invalidate(`invalidateCharacters` 등).
- API 응답 형태가 바뀌면 여기 타입을 함께 고친다.
- `PopularEntry`의 순위 집계는 `likes`를 사용한다.
