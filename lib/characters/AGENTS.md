# lib/characters/ — 시작용 예시 캐릭터

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`examples.ts` — 캐릭터가 없을 때 고를 수 있는 예시(`public/examples`), `createFromExample`. `example-files.ts` — 하루 등록 횟수에서 빼 줄 예시 파일의 해시.

`creation.ts` — 캐릭터 만들기의 장르·직업·의상·소품 목록, 단계 조건, 고른 내용 → 캐릭터 설정·프롬프트 줄. `concept-job.ts` — 캐릭터 그림 작업의 입력(`generations.pose.concept`)과 그림이 아직 없는 캐릭터 표시(`ref_path`가 `/pending`으로 끝남).

## 규칙
- 목록의 이름은 `characters.meta.creation`에 그대로 저장된다. 더하기만 하고 바꾸거나 지우지 않는다. 직접 적은 값은 `custom`에 따로 남아 자주 나오는 값을 목록 후보로 셀 수 있다.
- 그림이 아직 없는 캐릭터는 목록·상세 조회 때 `lib/server/character-drafts.ts`가 완성 그림을 붙이거나, 작업이 실패했으면 지운다. 작업실과 `generate`는 이 캐릭터를 쓰지 않는다.
- 예시 그림을 바꾸거나 더하면 `example-files.ts`의 해시도 바꾼다(`scripts/test-character-limit.cjs`).
- 이미지 라이선스는 `docs/rebuild/common/asset-licenses.md`에 있어야 한다.
