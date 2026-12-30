# lib/image/ — 브라우저 이미지 처리

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`file-url.ts` — 고른 파일의 미리보기 주소. `split-views.ts` — 옆·뒤가 한 장에 그려진 결과를 반으로 나눈다(`buildViewsPrompt`의 왼쪽 옆·오른쪽 뒤 순서와 맞춰야 한다). `thumbnail.ts` — 캐릭터 대표 그림의 썸네일. 자세 썸네일은 `lib/pose/use-saved-poses.ts`의 `thumbnailFromCapture`, 생성 결과 목록 썸네일은 `components/result-thumb.tsx`.
