# components/home/ — 홈 · 피드

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`home-view`(홈 조립), `composition-feed`(피드: 무한 스크롤, `useNearEnd` 감시 요소로 다음 페이지 요청, 로딩 중 카드 스켈레톤, 실패 시 "다시 불러오기")·`popular-poses`(인기 포즈), `feed-detail`·`feed-detail-page`(결과물 상세: 스타일·배경 등 생성 설정 표시), `popular-rows.ts`(서버 순위 → 차트 행, 공개 저장 자세 포함, 로딩·순위·추천 상태 `chartPhase`·`chartStatus`·`chartNote`; 홈 검색과 무관), `composition-info.ts`, `home-faq`.

## 규칙
- 검색 결과가 0건이면 빈 상태 아래에 "이런 포즈는 어때요?" 카드(최대 8장)를 보인다. 불러오는 중·피드 오류·검색어 없이 상황 필터만 쓴 경우에는 보이지 않는다. 후보는 받아 둔 공개 항목, 운영 예시, 예시 그림이 없는 기본 구도(작업실로 바로 연결, "기본 구도" 표시). 선정은 `lib/feed/suggestions.ts`.
- 피드 카드는 한 덩어리: 비율로 예약한 사진 상자 + 높이 고정 캡션(`lib/feed/card-box.ts`). 스켈레톤도 같은 크기. 열은 CSS columns가 아니라 `placeInColumns`로 나눠 사진 로드·페이지 추가에도 카드가 움직이지 않는다. 사진은 `lazy`·`async`(앞 4장만 eager). 첫 페이지 전에는 운영 예시를 숨긴다.
- 피드는 서버가 준 `next` 커서만 따라 24개씩 이어 붙이고(id 중복 제거), `next`가 null이면 멈춘다. 운영 예시 카드는 모든 페이지를 받은 뒤 맨 끝에만 붙인다.
- 공유 카드·상세의 작가는 `item.author`(닉네임·사진, `/creators/{id}` 링크, `components/profile/creator-avatar.tsx`). 없으면(0012 이전) "클릭툰 작가"/"내 작품"을 링크 없이 보인다.
- 피드 상세의 설정 값은 생성 기록에서 읽는다(`lib/feed/types.ts`). 없는 값(옛 기록)은 표시하지 않는다.
- 인기 차트는 순위 응답 전(수화 전 포함)에는 스켈레톤만 보인다. 추천 구도는 빈 응답·오류일 때만(`chartRows`의 `status`가 loading이면 행을 만들지 않는다). 오류면 "순위를 불러오지 못해 기본 구도를 보여 드려요" 안내와 함께 추천 구도만 보인다. 순위 행이 먼저, 추천은 빈자리만 채운다.
- 인기 차트는 기간 안에 받은 좋아요 수를 하트와 숫자로 보여 준다. API는 `likes`를 제공한다. 프리셋·2인 구도는 순위 없이 빈자리만 채운다.
- `home-faq`의 가격·무료 생성 문구는 서비스 규칙과 일치(바뀌면 `app/(app)/policy/AGENTS.md`의 "같이 바꿀 것").

사용 횟수는 공유 카드의 `uses`가 우선이다. 집계 요청은 `lib/feed/count-keys.ts`로 예시와 값이 누락된 공유 카드에 한정한다.
