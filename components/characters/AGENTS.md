# components/characters/ — 캐릭터

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`character-card`, `character-form`(등록·수정), `image-drop`(이미지 업로드).

## 규칙
- 업로드 이미지는 서버에서 형식·크기 검증. 비로그인은 `lib/local/characters.ts`(IndexedDB)에 보관.
- 캐릭터 메타 형식은 `types/character.ts`.
