루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# lib/feed/ — 공개 피드 타입

`types.ts` — 결과물의 생성 설정(`ResultSettings`: 스타일, 배경 등, 생성 기록에서 읽은 값), 공개 자세 항목.
`creator.ts` — 작가 공개 프로필(QA-10): 닉네임 검사(길이·문자·예약어·금칙어), 기본 이름 "작가 XXXX", 공개 응답 형태(`PublicAuthor`, `CreatorWork` 허용 목록). 클라이언트·서버 공용.
`creator-queries.ts` — 내 프로필·작가 작품 TanStack 쿼리(클라이언트).
`public-images.ts` — 공개 응답의 그림 주소 `/api/public-images/{saved|result|card|avatar}/{id}`(`publicImageUrl`). 목록 카드는 `cardImageUrl`로 640px 축소본(`card`)을, 상세는 원본(`result`)을 쓴다, 브라우저(`max-age`)·엣지(`s-maxage`) 캐시 시간. Worker는 내부 사본이 있어도 먼저 공개 여부를 확인한다. 캐시 계약을 바꾸면 `docs/rebuild/features/feed/2026-12-06-public-image-cdn-cache.md`도 고친다. 클라이언트·서버 공용.
`pagination.ts` — 홈 피드 페이지 규칙(홈에서 보는 값 `FeedView`와 주소 읽기·쓰기 `parseFeedView`·`feedViewPath`, 한 페이지 `FEED_PAGE_SIZE`=20, 최신은 `before` 시간 커서·인기는 `offset`·`FEED_RANKED_MAX`=200, `nextCursor`, `feedPageQuery`, 중복 id를 거르는 `mergePages`). 클라이언트·서버 공용.
`genres.ts` — 작품 장르 id와 이름. id는 DB(0034)에 저장되므로 추가만 한다. 이름은 캐릭터 만들기의 장르와 같아야 한다(테스트가 비교).
`suggestions.ts` — 홈 검색 0건의 포즈 제안 순수 함수: 표시 조건(`shouldSuggest`), 검색어와의 가까움(단어·몇 가지 표현·2인·두 글자 조각, AI·임베딩 없음), 인기(7일 사용×3+좋아요)·기본 순으로 채우기. 관련 없는 공개 결과는 원본을 받게 되므로 채우기에 쓰지 않는다(`scripts/test-feed-suggestions.cjs`).
`card-box.ts` — 피드 카드 크기 순수 함수: 저장 자세 비율 → 숫자(`aspectToRatio`, 없으면 3:4), 사진 상자(`cardBox`), 고정 캡션 높이, 앞 카드만 보고 정하는 열 배치(`placeInColumns`)와 이를 스크립트 없이 그리는 CSS 값(`feedLayout`). 공개 결과 항목의 `aspect`(너비/높이)는 `lib/server/feed.ts`가 채운다.
`popular.ts` — 인기 순위 API용 순수 함수. 숨긴 항목을 뺀 뒤 좋아요 수로 다시 순위를 매기고(`rerank`, SQL `dense_rank()`와 같은 규칙), 저장 자세의 실루엣을 읽는다(`savedPoseFigures`, 캐릭터 제외).

## 규칙
- 공개 응답에 이메일·`user_id`·`owner`를 넣지 않는다. 작가는 `public_id`로만 가리킨다. 공개 형태에 필드를 더하면 `*_KEYS`와 테스트를 같이 바꾼다.
- 새 생성 설정을 추가하면 여기와 `lib/server/feed.ts`, `components/home/feed-detail.tsx`에 이어 준다. 옛 기록은 null.

공개 결과·자세 썸네일·버전이 붙은 프로필 사진 주소는 `public-images.ts`의 `publicImageUrl`을 사용한다.

`count-keys.ts`는 운영 예시와 유효한 `uses`가 없는 공유 항목의 집계 키만 만든다. 0도 유효하다. 검증은 `scripts/test-feed-count-keys.cjs`를 쓴다.
