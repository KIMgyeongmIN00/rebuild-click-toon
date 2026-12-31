# components/characters/ — 캐릭터

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`character-card`, `character-form`(수정), `image-drop`(한 장 칸 `ImageDrop`, 참고 이미지 줄 `ImageRow`).

새 캐릭터(`/characters/new`)는 두 길이다.
- `create-funnel` — 새로 만들기 5단계. 질문 하나는 `choice-group`(목록, 기타, 디테일). 선택지와 넘어가는 조건은 `lib/characters/creation.ts`에만 둔다. 고른 내용은 브라우저에 임시 저장하고(이미지 제외) 로그인은 마지막 버튼에서 요청한다.
- `import-funnel` — 캐릭터 가져오기. 앞·옆·뒤가 다 있으면 그대로 등록, 없는 방향은 만들어 확인받는다. 확인 전에 나가면 작업 번호를 브라우저에 두고 다시 올 때 이어 간다(다시 차감하지 않게).
- `concept-job` — 생성 요청과 완료 기다리기. 두 길이 함께 쓴다.

공유(0038, 규칙은 `docs/rebuild/features/characters/README.md`):
- `share-panel` — 만든 회원이 켜고 끄는 스위치와 권한 확인 창. 체크는 사용자가 직접 한다.
- `work-cast` — 공개 작품 상세 창의 "등장 캐릭터"(원작자, 담기). `use-save-character` — 담기·빼기 요청.
- 다른 회원의 캐릭터는 `CharacterWithUrls.shared`가 있다. 이 값이 있으면 수정·삭제를 보이지 않고 원작자 이름을 보인다.

## 규칙
- **캐릭터 그림은 작품이 아니다.** AI로 만든 캐릭터 그림(`generations.kind = 'concept'`)은 내 작품·공개·제목·평가에 넣지 않는다. 캐릭터의 대표 그림이 되지 않은 것만 캐릭터 상세의 `AI로 만든 다른 캐릭터 그림`에 보인다(`drawings`). 이용 내역에는 크레딧 기록이라 함께 나온다.
- 업로드 이미지는 서버에서 형식·크기 검증. 비로그인은 `lib/local/characters.ts`(IndexedDB)에 보관.
- 캐릭터 메타 형식은 `types/character.ts`.
