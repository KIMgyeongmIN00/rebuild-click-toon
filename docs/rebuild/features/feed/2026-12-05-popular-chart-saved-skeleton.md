[피드·갤러리 README](README.md) · 앞선 작업: [QA-06 인기 포즈 차트의 서버 순위와 홈 검색 분리](2026-12-05-qa-06-chart-search.md)

# 인기 포즈 차트: 공개 저장 자세 표시, 비공개 제외, 로딩 스켈레톤 (2026-12-05)

QA-06 문서의 "검수 중 확인한 점"과 "남은 일"에 적힌 두 문제를 고쳤다. 첫 화면에서 추천 구도가 잠깐 보였다가 순위로 바뀌는 깜빡임도 함께 없앴다.

> **2026-12-06 변경:** 순위 기준이 "이 구도로 만들기" 사용 횟수(`composition_uses`)에서 기간 안에 받은 **좋아요 수**로 바뀌었다. 운영에 적용되지 않은 `0011`은 `popular_compositions_by_kind`를 바꾸지 않고 새 함수 `popular_by_likes`를 추가하도록 다시 썼다. 순위는 `dense_rank()`(1, 2, 2, 3)다. 아래의 사용 횟수·`rank()` 설명은 이 문서 시점의 기록이다. 자세한 내용은 [인기 순위를 좋아요 수로](2026-12-06-popular-by-likes.md).

> **2026-12-06 변경:** 오류일 때 안내 문구를 따로 두고 `chartRows`에 `status`를 넣었다. [서버 상태와 함께 기본 포즈 표시](2026-12-06-server-gated-default-poses.md).

## 문제

1. **공개 저장 자세가 차트에 나오지 않는다.** 순위 SQL은 `saved:<id>` 키에도 순위를 매기지만, 화면은 이 행을 버린다. 서버 순위를 그대로 쓰므로 번호가 빈다(예: 1, 2, 4).
2. **비공개·삭제된 저장 자세도 집계된다.** 남이 볼 수 없는 자세가 순위를 차지하고, 공개 자세의 순위를 밀어낸다. 공개 결과도 마찬가지다. 나중에 비공개로 바꾼 결과는 API가 빼지만, 그 자리의 번호가 비어 보인다.
3. **로딩 중에 추천 구도가 먼저 보인다.** 서버 HTML과 순위 응답을 기다리는 동안 추천 구도 10개와 "추천 1위" 카드가 그려진다. 응답이 오면 순위 행으로 통째로 바뀐다.

## 원인 분석

변경 전 커밋 `0583904` 기준이다.

- `supabase/migrations/0016_public_results_and_feed.sql:99-113` `popular_compositions_by_kind`: `scoped`는 키 접두사(`result:` 여부)로만 거른다(`:101`). `saved:`·`result:` 항목이 공개 상태인지는 보지 않는다. `rank()`(`:104`, `:108`)는 비공개 항목을 포함해서 계산된다.
- `app/api/compositions/popular/route.ts:29`: 정보를 붙이는 분기가 `kind === "result"` 하나뿐이다. 자세 탭의 `saved:` 항목은 키만 내려간다. 결과 탭은 비공개 결과를 빼지만(`:33`), 남은 항목의 순위를 다시 매기지 않는다.
- `components/home/composition-info.ts:11`: `compositionInfo`는 `preset:`·`duo:`만 해석하고 `saved:`에는 null을 돌려준다.
- `components/home/popular-rows.ts:34-35`: 정보가 null인 행은 버린다. 그래서 저장 자세 행이 빠지고, 그 순위 번호가 빈다.
- `components/home/popular-poses.tsx:43-44`: 수화 전이나 응답 전에는 `ranked`가 없어서 `chartRows([])`를 호출한다. 이 호출이 추천 구도 10개를 만들고, `:115`의 "아직 집계 중" 안내까지 그린다. 로딩과 "집계 없음"을 구분하지 않았다.

## 해결 방안

### DB: `supabase/bootstrap/0011_popular_public_only.sql` (신규, 운영 미적용 — 2026-12-06에 `popular_by_likes` 추가로 다시 씀)

- `popular_compositions_by_kind(p_window text, p_kind text)`를 `create or replace`로 바꾼다. 이름, 인자, 반환 열(`composition_key, uses, rank, previous_rank`)은 0016과 같다. API는 바꾸지 않아도 된다.
- 순위에 넣기 전에 키를 `visible` CTE로 거른다.
  - `saved:<id>`: 저장 자세가 있고, `deleted_at is null`이고, `visibility <> 'private'`일 때만 센다. 공개 값은 `composition`·`with_image`다.
  - `result:<id>`: `generations.visibility <> 'private'`, `status = 'done'`, `result_path is not null`일 때만 센다.
  - `preset:`·`duo:`는 그대로 센다. UUID가 아닌 `saved:`·`result:` 키는 오류 없이 빠진다.
- 현재 기간과 이전 기간 모두 거른 키로 `rank()`를 계산한다. 동점끼리 같은 순위를 받는 것 말고는 번호가 비지 않는다. 이전 순위도 같은 기준이라 ▲▼ 계산이 어긋나지 않는다.
- `composition_uses`는 지우지 않는다. 다시 공개하면 그동안의 사용 횟수가 다시 집계된다.
- 사용 기록은 `2 × 기간` 안에서만 읽는다. 이전 함수도 그 밖의 기록은 쓰지 않았으므로 결과는 같다.
- 검증 파일은 `0011_popular_public_only_verify.sql`이다. `begin … rollback` 안에서 픽스처(공개·비공개·삭제 자세, UUID 아닌 키, 공개·비공개 결과)를 만들고 다음을 단언한다. 비공개·삭제·UUID 아닌 키는 순위에서 빠진다. 공개 자세는 1위, 프리셋은 2위다. 모든 행의 순위는 "자기보다 많이 쓰인 행 수 + 1"이다. 비공개 결과는 빠진다. 다시 공개하면 사용 횟수 1000이 그대로 나온다. anon은 실행할 수 없다.

### API: `app/api/compositions/popular/route.ts`

- 자세 탭에 `saved:` 항목이 있으면 `saved_poses`를 서버(service role)로 읽는다. 조건은 `id in (…)`, `deleted_at is null`, `visibility <> 'private'`이다. 가져오는 열은 `id, name, scope, data, thumb_path`뿐이고 소유자·태그·설명은 읽지 않는다.
- 각 항목에 `saved: { id, name, image, figures }`를 붙인다. `image`는 썸네일 서명 URL이다. 서명은 `signedUrls`로 한 번에 받는다(Worker 하위 요청 1회). `figures`는 실루엣용 `{ pose, position, rotationY }`이며 캐릭터 정보는 없다. 공개가 아니거나 없는 저장 자세는 응답에서 뺀다.
- 결과 탭에는 `result_path is not null` 조건을 추가했다.
- 두 탭 모두 뺀 뒤 `rerank()`(`lib/feed/popular.ts`, 신규)로 순위를 다시 매긴다. SQL `rank()`와 같은 규칙(자기보다 많이 쓰인 수 + 1)이다. 0011을 적용하면 이 단계에서 바뀌는 순위가 없다. 적용 전(0016)에도 화면 번호가 비지 않는다.

### 화면

- `components/home/popular-rows.ts`
  - `chartRows`가 `entry.saved`가 있는 항목을 행으로 만든다. 행에는 서버 순위, 이름, "공개 자세"(2인이면 "공개 자세 · 2인"), `/workshop?saved=<id>`, 썸네일이 들어간다. `saved` 정보가 없는 `saved:` 키는 예전처럼 추측하지 않고 버린다.
  - 순수 함수 `chartPhase(hydrated, query)`를 추가했다. 반환값은 `loading`, `ranked`, `fallback` 중 하나다.
    - `loading`: 수화 전이거나 응답 전.
    - `ranked`: 응답에 항목이 있음. 재조회가 실패해도 남아 있는 순위는 유지한다.
    - `fallback`: 빈 응답이거나 오류.
- `components/home/popular-poses.tsx`
  - `loading`이면 `ChartSkeleton`을 그린다. 큰 카드 자리(4/3, sm 이상 4/5 비율, 제목·설명·버튼 막대)와 40px 행 10개로 이루어진다. 색은 `surface-2`, `animate-pulse`를 쓴다(갤러리·피드 상세와 같은 방식). 감싸는 요소에 `aria-busy="true"`를 두고, 화면 낭독기용으로 `role="status"` "인기 포즈 순위를 불러오는 중"을 둔다.
  - 추천 구도와 "아직 집계 중" 안내, 결과 탭의 "아직 … 공개 결과가 없어요"는 `fallback`일 때만 보인다.
  - 서버 HTML도 스켈레톤으로 시작하므로 수화 불일치가 없다.

DESIGN.md에는 스켈레톤 규칙이 따로 없다. 기존 화면(`app/(app)/gallery/page.tsx`, `components/home/feed-detail.tsx`)의 `animate-pulse` + `surface-2` 자리표시를 따랐다.

## 측정 방법과 성과

- `scripts/test-popular-chart.cjs`: 4건에서 9건으로 늘었고 모두 통과한다.
  - 저장 자세가 서버 순위 3을 유지한 채 행으로 나온다(이름·썸네일·`/workshop?saved=<id>`). 1, 1, 3, 4, 5위에 빈 번호가 없다.
  - `rerank`: 0016 응답에서 비공개 항목이 빠진 경우 1, 3, 3, 5위가 1, 2, 2, 4위가 된다. 빠진 항목이 없으면 SQL 순위와 같다. 추가 필드(`saved`)는 그대로 남는다.
  - `savedPoseFigures`: 카메라 자세, 깨진 데이터, 리그 포즈 없는 인물은 빈 배열이 된다. 캐릭터 ID는 응답에 들어가지 않는다.
  - `chartPhase`: 수화 전 `loading`, 응답 전 `loading`, 항목 있음 `ranked`, 빈 응답 `fallback`, 오류 `fallback`, 오류이지만 이전 데이터 있음 `ranked`.
  - 0011 SQL의 정적 검사: 함수 시그니처와 반환 열이 같은지, 공개·삭제 조건이 있는지, 두 기간 모두 `visible`과 조인하는지, 권한 회수, 삭제문 없음, verify 파일이 `begin … VERIFY_OK … rollback` 구조인지 확인한다.
- `npx tsc --noEmit`: 오류 없음.
- `npm run lint`: 통과.
- `npm test`: 269건 모두 통과(`localhost:1059` 브라우저 테스트 포함).
- SQL 드라이런은 하지 못했다. 이 환경에는 로컬 Postgres와 Docker가 없다. 운영 DB에는 실행하지 않았다.
- 브라우저 확인: 이 worktree에서 `next dev --webpack -p 1064`를 띄우고 Playwright(시스템 Chrome)로 홈을 열었다. 느린 네트워크 대신 `/api/compositions/popular` 응답을 3초 늦췄다. 측정 스크립트는 git에서 제외된 `artifacts/popular-chart-check/`에 있다.
  - 로딩 중(1280px·390px): `aria-busy` 스켈레톤과 행 자리 10개가 보였다. "인기 포즈 순위를 불러오는 중"이 있었고, 추천 구도나 "아직 집계 중" 문구는 없었다. 서버 HTML(`fetch /`)에도 스켈레톤 문구가 있었고 추천 안내 문구는 없었다.
  - 실제 응답: 개발 DB의 실시간 자세 집계가 비어 있어서, 응답 뒤에 추천 구도 10개와 안내 문구가 나왔다(`fallback`).
  - 순위가 있는 경우: API 응답을 모의해 `preset:run` 1위, 공개 저장 자세 2위, `duo:hug` 3위로 주었다. 행은 "1 달리기 9회 ▲1 / 2 공개 저장 자세 예시 7회 NEW / 3 포옹 4회 ▼2 / – 마주보고 대화 …"로 나왔다. 저장 자세를 고르자 큰 카드 라벨이 "실시간 2위", 버튼 링크가 `/workshop?saved=<id>`가 되었다.
  - 레이아웃 이동: 섹션 높이는 1280px에서 스켈레톤 481px, 순위 481px로 같았다. 390px에서는 840px과 841px이었다. 추천 구도로 끝날 때만 안내 한 줄(약 27px)이 더해진다.

## 남은 일

- **`supabase/bootstrap/0011_popular_public_only.sql` 운영 적용(사용자 승인 필요).** 2026-12-06부터 내용은 `popular_by_likes` 추가다([인기 순위를 좋아요 수로](2026-12-06-popular-by-likes.md)). 적용 전에 verify를 이어 붙인 드라이런(`… _verify.sql`, `VERIFY_OK` 후 rollback)을 먼저 돌린다. 적용 뒤 `supabase/bootstrap/AGENTS.md`의 "적용됨" 목록으로 옮긴다. 적용 전에도 API가 비공개 항목을 빼고 순위를 다시 매기므로 화면 번호는 비지 않는다. 다만 비공개 항목이 10위 안의 자리를 차지해서, 차트가 10개보다 적게 차거나 추천 구도로 채워질 수 있다.
- 0011 적용 전에는 이전 순위(▲▼)도 비공개 항목을 포함해 계산된다(API가 옛 함수로 대체할 때). 적용하면 좋아요 순위로 바뀌며 해결된다.
- 썸네일도 실루엣도 없는 저장 자세(카메라 각도만 저장한 자세)는 큰 카드가 빈 회색 칸으로 보인다. 별도 그림을 둘지는 디자인 결정이 필요하다.
- 탭을 바꿀 때도 처음 조회하는 기간·종류는 스켈레톤이 잠깐 보인다. 이전 탭의 순위를 유지할지(`placeholderData`)는 정하지 않았다.
- 피드 README 색인에 이 문서를 연결하는 일(공유 색인이라 이번 작업에서는 건드리지 않음).
