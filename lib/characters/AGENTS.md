# lib/characters/ — 시작용 예시 캐릭터

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`examples.ts` — 캐릭터가 없을 때 고를 수 있는 예시(`public/examples`), `createFromExample`. `example-files.ts` — 하루 등록 횟수에서 빼 줄 예시 파일의 해시.

## 규칙
- 예시 그림을 바꾸거나 더하면 `example-files.ts`의 해시도 바꾼다(`scripts/test-character-limit.cjs`).
- 이미지 라이선스는 `docs/rebuild/common/asset-licenses.md`에 있어야 한다.
