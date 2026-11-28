# lib/feed/ — 공개 피드 타입

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`types.ts` — 결과물의 생성 설정(`ResultSettings`: 스타일, 배경 등, 생성 기록에서 읽은 값), 공개 자세 항목.

## 규칙
- 새 생성 설정을 추가하면 여기와 `lib/server/feed.ts`, `components/home/feed-detail.tsx`에 이어 준다. 옛 기록은 null.
