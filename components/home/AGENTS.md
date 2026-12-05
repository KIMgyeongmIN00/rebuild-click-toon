# components/home/ — 홈 · 피드

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`home-view`(홈 조립), `composition-feed`·`popular-poses`(피드·인기 포즈), `feed-detail`·`feed-detail-page`(결과물 상세: 스타일·배경 등 생성 설정 표시), `popular-rows.ts`(서버 순위 → 차트 행, 홈 검색과 무관), `composition-info.ts`, `home-faq`.

## 규칙
- 피드 상세의 설정 값은 생성 기록에서 읽는다(`lib/feed/types.ts`). 없는 값(옛 기록)은 표시하지 않는다.
- `home-faq`의 가격·무료 생성 문구는 서비스 규칙과 일치(바뀌면 `app/(app)/policy/AGENTS.md`의 "같이 바꿀 것").
