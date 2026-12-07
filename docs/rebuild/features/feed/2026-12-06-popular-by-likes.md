[피드·갤러리 README](README.md) · 앞선 작업: [인기 차트 공개 저장 자세·스켈레톤](2026-12-05-popular-chart-saved-skeleton.md)

# 인기 순위를 좋아요 수로 (2026-12-06)

사용자 결정: 홈 "실시간 인기 포즈" 차트(자세·결과 탭, 실시간·오늘·주간)는 "이 구도로 만들기" 클릭 수가 아니라 **좋아요 수**로 순위를 매긴다.

2026-12-07 후속 작업에서 운영의 0011 적용을 확인했다. 새 Worker 코드는 `popular_by_likes`만 호출하고 `likes`를 응답한다. 화면은 하트와 좋아요 수를 표시한다. RPC 오류 시 API는 빈 목록을 반환해 자세 탭에 기본 구도가 나온다. 가짜 API 응답으로 1280px·390px에서 좋아요 12·7·7개, 공동 2위, 결과 탭 빈 상태, 가로 넘침 없음을 확인했다. 아래 해결 방안과 검증은 2026-12-06 당시의 기록이다.

## 문제

- 차트가 `composition_uses`(작업실에서 "이 구도로 만들기"를 누른 횟수)로 순위를 매겼다. 사람들이 좋아한 자세·결과가 아니라 많이 열어 본 구도가 올라간다.
- 프리셋·2인 구도도 사용 횟수로 순위에 올랐다. 이것들은 좋아요를 받을 수 없으므로, 좋아요 기준에서는 순위에 들어갈 수 없다.
- 운영 상황(2026-12-06, 읽기 전용 확인): `composition_uses` 51행, `generation_likes` 10행, `composition_likes` 0행.

## 원인 분석

변경 전 커밋 `a32d620` 기준이다.

- `supabase/migrations/0016_public_results_and_feed.sql:90-114` `popular_compositions_by_kind`: `composition_uses`만 센다. 좋아요 테이블(`composition_likes` 0015, `generation_likes` 0016)은 피드 정렬(`feed_items`의 `uses×3 + likes`)에서만 쓰였다.
- `supabase/bootstrap/0011_popular_public_only.sql`(운영 미적용): 같은 함수를 공개 항목만 세도록 고친 것이었고, 기준은 여전히 사용 횟수였다.
- `app/api/compositions/popular/route.ts`가 이 함수의 `uses`를 그대로 내려 주고, `components/home/popular-poses.tsx`가 행마다 "N회", 큰 카드에 "N회 사용"을 보였다.

## 해결 방안

### DB: `supabase/bootstrap/0011_popular_public_only.sql` (다시 씀, 운영 미적용)

파일 이름은 그대로 두었다(백로그·README가 이 이름을 가리킨다). 내용은 **새 함수 하나를 추가**하는 것뿐이다.

- `public.popular_by_likes(p_window text, p_kind text) returns table (composition_key text, likes bigint, rank int, previous_rank int)`
  - `security definer`, `set search_path = ''`, `revoke all … from public, anon, authenticated`, `grant execute … to service_role`. 0016의 `popular_compositions_by_kind`와 같은 권한이다(서버만 호출).
  - `p_kind = 'pose'`: `composition_likes` ⨝ `saved_poses`, `deleted_at is null and visibility <> 'private'`인 자세만. 키는 `saved:<id>`.
  - `p_kind = 'result'`: `generation_likes` ⨝ `generations`, `visibility <> 'private' and status = 'done' and result_path is not null`인 결과만. 키는 `result:<id>`.
  - 기간은 좋아요를 누른 시각(`created_at`) 기준이다. 실시간 1시간, 오늘 서울 자정부터, 그 밖은 7일. 이전 기간(같은 길이 바로 앞)의 순위가 `previous_rank`이고 없으면 null(NEW). 경계는 기존과 같다: 현재 기간은 `> now() - span`, 이전 기간은 `> now() - 2·span`이고 `<= now() - span`.
  - 순위는 `dense_rank()`다. 동점은 같은 순위이고 다음 순위는 이어진다(1, 2, 2, 3). 숨긴 항목은 순위 계산 전에 빠지므로 자리를 차지하지 않는다.
  - 최대 10행. 동점이 10위 경계에 걸리면 최근 좋아요 시각, 그다음 키 순으로 자른다.
  - 좋아요는 지우지 않는다. 비공개였다가 다시 공개하면 그동안의 좋아요가 다시 집계된다.
- `popular_compositions_by_kind`는 **그대로 둔다.** 지금 배포된 Worker가 이 함수를 부르고, 새 API도 0011 적용 전에는 이 함수로 대체한다. 0011에 있던 "공개 항목만 세기" 수정은 뺐다. 새 API가 이 함수를 쓰는 것은 대체 경로뿐이고, 그 경로에서도 API가 비공개 항목을 빼고 순위를 다시 매긴다.
- 검증 파일 `0011_popular_public_only_verify.sql`(`begin … rollback`, `VERIFY_OK`). 회원 70명과 자세·결과 픽스처를 만들고 다음을 단언한다.
  - 비공개·삭제된 자세의 좋아요(각 60개)는 순위에 없다. 비공개 결과도 없다.
  - 기간 경계: 정확히 1시간 전, 61분 전의 좋아요는 실시간 현재 기간에 들지 않는다. 서울 자정 3시간 전의 좋아요는 오늘에 들지 않고 주간에는 든다.
  - 실시간 순위·수·이전 순위: a 40개 1위 NEW, b·c 30개 공동 2위(b는 이전 기간 2위, c는 NEW), d 20개 3위(4위가 아님). 이전 기간은 e 45 / b 35 / f 25.
  - 모든 행의 순위 = 자기보다 많은 서로 다른 좋아요 수의 개수 + 1, 10행 이하.
  - 주간: b가 65개로 1위, g가 2위.
  - 결과 탭은 `result:`만, 자세 탭은 `saved:`만 나온다.
  - 비공개 자세를 다시 공개하면 좋아요 60개가 그대로 나온다.
  - anon·authenticated는 실행할 수 없고 service_role은 실행할 수 있다. `popular_compositions_by_kind`가 남아 있다.

### API: `app/api/compositions/popular/route.ts`

- `popular_by_likes`를 먼저 부르고, 응답 항목은 `{ key, likes, rank, previousRank }`다.
- 함수가 없다는 오류(`PGRST202` PostgREST 스키마 캐시, `42883` Postgres)이면 `popular_compositions_by_kind`로 대체하고 `{ key, uses, rank, previousRank }`를 보낸다. 0011보다 먼저 배포해도 차트가 그대로 나온다. 그 밖의 오류는 예전처럼 빈 목록이다.
- 공개 여부를 다시 확인하고 순위를 다시 매기는 단계는 그대로다. `rerank()`(`lib/feed/popular.ts`)는 SQL에 맞춰 `dense_rank()` 규칙으로 바꿨고, 값은 `likes`(없으면 대체 경로의 `uses`)다.

### 화면

- `lib/data/queries.ts` `PopularEntry`: `likes?`(좋아요 순위)와 `uses?`(대체 순위)를 둘 다 선택 필드로 둔다.
- `components/home/popular-rows.ts` `ChartRow`: `likes`를 추가했다. 좋아요 순위 행은 `likes`만, 대체 순위 행은 `uses`만, 추천 구도는 둘 다 null이다.
- `components/home/popular-poses.tsx`
  - 행 오른쪽에 하트 + 숫자(`aria-label="좋아요 N개"`). 큰 카드 설명줄도 "… · ♥ N"이다. 대체 순위일 때만 예전처럼 "N회"다.
  - 프리셋·2인 구도는 좋아요를 받을 수 없으므로 순위 없이 빈자리를 채우는 추천으로만 나온다(동작은 그대로).
  - 빈 상태 문구: "아직 이 기간에 좋아요를 받은 공개 자세가 없어 기본 구도를 먼저 보여 드려요.", "아직 이 기간에 좋아요를 받은 공개 결과가 없어요."
  - 로딩 스켈레톤은 그대로다.

## 측정 방법과 성과

- `scripts/test-popular-chart.cjs` 9건에서 11건으로 늘었고 모두 통과한다.
  - 차트 행: 좋아요 수와 dense 순위(1, 1, 2, 3, 4), ▲▼·NEW가 서버 값 그대로다. 좋아요 순위 행에는 사용 횟수가 없다.
  - 화면 소스에 하트 아이콘과 "좋아요 N개" 라벨이 있고 "회 사용"이 없다. 대체 순위 행은 `uses`를 유지한다.
  - `rerank`: 비공개 항목이 빠지면 1, 3, 3, 4위가 1, 2, 2, 3위가 된다. 빠진 것이 없으면 SQL 순위와 같다. 대체 경로의 사용 횟수도 같은 규칙이다.
  - API 라우트(가짜 service-role 클라이언트): `popular_by_likes`를 기간·종류 인자로 부르고 대체 경로는 부르지 않는다. 그사이 비공개가 된 자세는 빠지고 순위를 다시 매긴다. `PGRST202`·`42883`이면 `popular_compositions_by_kind` 응답(`uses`)으로 대체한다. 다른 오류는 빈 목록이고 대체하지 않는다.
  - SQL 정적 검사: 시그니처·반환 열, 두 좋아요 테이블과 공개 조건, `composition_uses`를 읽지 않음, 기간 정의, `dense_rank()` 두 번, `limit 10`, 권한, 삭제·변경문 없음, `popular_compositions_by_kind`를 건드리지 않음, verify 구조와 단언 항목.
- `npx tsc --noEmit`(`.next/` 밖 오류 0), `npm run lint` 통과. `npm test` 317건 중 316건 통과. 실패한 1건(`test-pose-control-panel.cjs`, `localhost:1059` 브라우저 테스트, 이번 변경과 무관)은 다시 돌리니 통과했다.
- 브라우저(이 worktree의 `next dev --webpack -p 1068`, Playwright + 시스템 Chrome, 1280px·390px): 연결된 DB에는 0011이 없어 API가 옛 순위(`uses`)로 대체해 응답하는 것을 확인했다. 좋아요 순위는 응답을 모의해(12·7·7개) 확인했다. 행은 "1 벽에 기대기 ♡12 ▲1 / 2 손 흔들기 ♡7 NEW / 2 둘이 마주보기 ♡7 ▼1 / – 마주보고 대화 …"로 나왔고, 큰 카드 설명줄은 "벽에 기대기 · 공개 자세 · ♡12"였다. 결과 탭의 빈 응답에서는 새 빈 상태 문구가 나왔다. 두 폭 모두 가로 넘침이 없었다. 스크립트는 git에서 제외된 `artifacts/popular-by-likes/`에 있다.
- **SQL 드라이런은 하지 못했다.** 이 환경에는 로컬 Postgres·Docker가 없고, 운영 DB에는 실행하지 않았다. 적용 전에 마이그레이션 + verify를 한 트랜잭션으로 이어 붙여 롤백 실행해 `VERIFY_OK`를 확인해야 한다.

## 남은 일

1. **운영 적용 완료.** 0011은 2026-12-07 운영 DB 읽기 전용 조회에서 확인했다.
2. 운영의 좋아요가 아직 적다(자세 0, 결과 10). 적용 직후 자세 탭은 대부분 추천 구도로 채워진다. 좋아요를 늘릴 장치(피드 카드의 좋아요 버튼 노출 등)는 따로 정한다.
3. **옛 순위 경로 정리 완료.** API와 화면에서 이전 집계를 제거했다. 기존 DB 함수는 유지한다.
4. 순위 방식: `dense_rank()`(1, 2, 2, 3)로 정했다. 기존 차트는 `rank()`(1, 2, 2, 4)였다. 바꾸려면 SQL 두 곳과 `rerank`를 함께 바꾼다.
5. 자기 작품에 누른 좋아요도 센다(피드 좋아요 수와 같은 기준). 빼려면 `owner <> user_id` 조건을 더한다.
6. 피드 README 색인에 이 문서를 연결하는 일(공유 색인이라 이번 작업에서는 건드리지 않음).
