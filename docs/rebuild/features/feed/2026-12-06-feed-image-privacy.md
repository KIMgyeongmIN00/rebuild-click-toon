[피드·갤러리 README](README.md) · 앞선 작업: [QA-10 작가 공개 프로필](2026-12-05-qa-10-creator-profile.md) "남은 일" 4

# 공개 피드 그림 주소에서 사용자 ID·캐릭터 ID 없애기 (2026-12-06)

## 문제

공개 응답(피드, 인기 차트, 피드 상세, 작가 프로필, 공개 자세)의 그림 주소가 Storage 서명 URL이었다. 서명 URL에는 파일 경로가 그대로 들어 있다.

- 공개 자세 썸네일: `pose-thumbs/<소유자 auth user id>/<자세 id>.webp`. 피드 항목에는 작가 `public_id`(QA-10)도 함께 있으므로, 공개 ID와 인증 ID를 이어 붙일 수 있었다.
- 결과 그림: `results/<character id>/…`. 남의 캐릭터 ID가 드러났다.
- 서명 URL은 응답의 JSON에만 있었고 서버 HTML(`/feed/[id]`, `/creators/[id]`)에는 없었다. 두 페이지는 그림을 브라우저에서 API로 받는다.

## 원인 분석

변경 전 커밋 `c4ae6a1`(인기 순위 좋아요 변경 직후) 기준이다.

- `lib/server/saved-poses.ts` `toEntry`: 본인 목록과 공개 응답이 함께 쓰는 함수다. `signedUrl(THUMB_BUCKET, row.thumb_path)`와 "결과 그림과 함께 공개"의 `signedUrl(RESULT_BUCKET, result_path)`를 넣는다. 썸네일 경로는 `uploadThumb`가 `${owner}/${id}.<ext>`로 만든다.
- `lib/server/feed.ts` `toResultItem`: `signedUrl(RESULT_BUCKET, row.result_path)`. 경로는 생성 작업이 `<character_id>/…`로 저장한다.
- `toPoseItem`이 `toEntry`를 부르고, 피드(`app/api/feed`), 상세(`feedDetail`), 작가 프로필(`creatorWorksPage`)이 이 둘을 쓴다. `app/api/compositions/popular`는 썸네일을 `signedUrls`로 직접 서명했다. `app/api/saved-poses/[id]/public`도 `toEntry`를 썼다.
- 같은 이유로 작가 프로필은 행마다 서명 요청을 했다. 자세 행은 썸네일 서명(그 뒤 `toCreatorWork`가 버림)과 결과 그림 조회·서명까지 최대 3번이다. 24행이면 Worker 하위 요청 한도(50)를 넘을 수 있었다.

## 해결 방안

### 공개 이미지 라우트 `GET /api/public-images/{kind}/{id}`

- `kind`는 `saved`(공개 자세 썸네일) 또는 `result`(결과 그림). `id`는 자세 id 또는 생성 id다. 둘 다 이미 공개 응답에 있는 값이라 새로 드러나는 정보가 없다.
- 요청마다 지금 공개인지 확인한다(`publicImageSource`, `lib/server/public-images.ts`).
  - `saved`: `deleted_at is null`, `visibility <> 'private'`, 썸네일 있음.
  - `result`: `status = 'done'`, 그림 있음, 그리고 결과가 공개이거나 삭제되지 않은 `with_image` 자세가 이 결과를 보여 줄 때(피드는 그런 결과를 자세 카드로 보여 준다).
  - 그 밖(비공개, 삭제, 미완료, 모르는 id, UUID 아닌 값, 다른 kind)은 Storage에 묻지 않고 404(`no-store`)다.
- 확인되면 `storageObject()`(`lib/supabase/server.ts`)가 service role로 `/storage/v1/object/authenticated/<bucket>/<path>`를 받아 **본문 스트림을 그대로** 응답에 넘긴다. 버퍼링이나 디코딩을 하지 않는다.
- 서명 URL로 리다이렉트하지 않는다. `Location` 헤더에 경로가 드러나기 때문이다.
- 응답 헤더는 허용 목록이다: `Content-Type`(`image/webp`·`image/png`·`image/jpeg`만, 그 밖은 404), `Content-Length`, `ETag`, `Cache-Control: public, max-age=300`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'`. Storage의 다른 헤더는 넘기지 않는다.
- 캐시: 브라우저는 5분(`PUBLIC_IMAGE_MAX_AGE`, `lib/feed/public-images.ts`) 동안 다시 받지 않는다. 비공개로 바꾸면 엣지 캐시 도입(2026-12-06-public-image-cdn-cache.md) 이후로는 늦어도 약 1시간 뒤 404가 된다(브라우저 5분). 그 뒤에는 `If-None-Match`를 Storage에 넘겨, 바뀌지 않았으면 본문 없이 304를 돌려준다.

### 공개 응답의 주소 교체

- `toPublicEntry()`(`lib/server/saved-poses.ts`, 신규): 공개용 자세 변환이다. `thumbUrl = /api/public-images/saved/<id>`, `resultUrl = /api/public-images/result/<result_generation_id>`. 스토리지 요청이 없는 동기 함수다.
- `toPoseItem`은 `toPublicEntry`를, `toResultItem`은 `/api/public-images/result/<id>`를 쓴다. 피드, 피드 상세, 작가 프로필이 함께 바뀐다.
- 인기 차트(`app/api/compositions/popular`)의 저장 자세 썸네일과 `app/api/saved-poses/[id]/public`도 바꿨다.
- 본인만 보는 화면(내 작품, 작업실, 자세 저장 창, 캐릭터)은 그대로 서명 URL(`toEntry`, `resultImages`)을 쓴다.
- 효과: 공개 응답 하나당 서명 요청이 0번이 됐다. 피드 24행도 Worker 하위 요청을 쓰지 않는다(작가 조회 1번은 그대로).

### 커서 검사 (사전 리뷰 지적)

- `GET /api/feed`·`GET /api/creators/[id]`의 `?before=`는 `Date.parse`만 통과하면 그대로 Postgres로 넘어갔다. `2026` 같은 값은 PG 오류(프로필은 500)가 났다.
- `cursorTime()`(`lib/server/feed.ts`)은 API가 `next`로 내주는 ISO 시각 형식(마이크로초, `Z` 또는 `+00:00`)만 받는다. 그 밖의 값은 null, 즉 처음 페이지가 된다.
- `(created_at, id)` 순서로 경계 동률을 처리하려면 0012의 `creator_works` 시그니처를 바꿔야 한다. 0012는 다른 작업의 마이그레이션이라 이번에는 바꾸지 않았다(남은 일).

### Worker 부담과 그림 크기

- 썸네일(WebP, 400KB 이하, 보통 수십 KB)은 작다.
- 결과 원본은 크다. 로컬에서 받아 보니 1024×1536 PNG 한 장이 약 2.3MB였다. 피드 카드는 원래도 원본을 썼다(서명 URL로 Supabase에서 직접 받았다). 이제는 같은 바이트가 Worker를 거쳐 간다.
- 판단: 그대로 흘려보내도 된다.
  - 본문을 스트림으로 넘기므로 Worker CPU 시간은 바이트 수와 거의 상관없다. 디코딩·버퍼링이 없다.
  - Workers는 응답 전송량에 요금을 매기지 않는다. Supabase 전송량은 전과 같다.
  - 요청 하나가 하위 요청 2번(DB 조회 1번, 결과가 비공개이고 자세로 보여 줄 때만 +1, Storage 1번)이다.
- 대신 브라우저 5분 캐시와 304 재검증이 생겨, 같은 그림을 다시 보면 Storage 전송이 줄어든다.
- 더 줄이려면 공개용 작은 그림이 필요하다(남은 일). 지금의 목록 썸네일(`results/<owner>/<id>.thumb.webp`)은 브라우저가 만들어 올린 파일이라 공개 피드에는 쓰지 않는다(`lib/server/AGENTS.md`).

## 측정 방법과 성과

- `scripts/test-public-image-privacy.cjs`(신규, 5건, 가짜 service-role 클라이언트, 서명 함수는 경로를 그대로 담은 URL을 돌려주게 해 둠)
  - 피드, 인기 차트(자세·결과), 피드 상세(결과·자세·결과 그림과 함께 공개한 자세), 작가 프로필, 공개 자세 응답을 JSON으로 직렬화한다. 소유자 ID와 캐릭터 ID가 없다. 남은 UUID는 모두 공개 항목 id다. `sign`·`token=`·`pose-thumbs`·`results/`가 없다.
  - 그림 주소가 `/api/public-images/…`다.
  - 이 응답들을 만드는 동안 서명 함수가 한 번도 불리지 않는다. 공개 응답 파일에 `signedUrl(s)(` 호출이 없다.
  - 라우트: 공개 썸네일·공개 결과·자세로 보여 주는 비공개 결과는 200이다. 헤더에 경로가 없고 `Location`도 없다. `Cache-Control: public, max-age=300`, ETag가 있고, `If-None-Match`면 304다.
  - 라우트: 비공개·삭제 자세, 비공개·미완료 결과, 다른 종류의 id, 모르는 id, `../x`, 경로 모양 id, 다른 kind는 404이고 Storage에 묻지 않는다. 공개를 끄면 바로 다음 요청이 404다. 그림을 보여 주던 자세를 지우면 결과도 404다. SVG가 오면 404다.
  - 커서: ISO 시각만 통과하고 `2026`, `nope`, 날짜만, HTTP 날짜, 범위를 벗어난 값은 null이다.
- `scripts/test-creator-profile.cjs`: 결과 그림 URL에 캐릭터 ID가 남는다는 예외를 지우고 "어디에도 없음"으로 바꿨다. `?before=2026`이 null이 되는 것도 본다.
- 로컬(`next dev --webpack -p 1068`, 연결된 DB 읽기만)
  - `GET /api/feed?sort=latest`: 24개 항목, 응답에 `token=`·`/sign/`이 없다. 그림 주소는 `/api/public-images/result/<id>`다.
  - 그 주소: 200, `image/png` 1024×1536(2,289,752바이트), `cache-control: public, max-age=300`, `etag`, CSP, nosniff. 같은 ETag로 다시 요청하면 304. 없는 id는 404.
  - Playwright(시스템 Chrome) 홈 화면, 1280px·390px: 피드 그림 24개가 모두 `/api/public-images/`에서 왔다. 브라우저가 `supabase.co/storage`로 보낸 요청은 0개, HTML에 서명 URL이 없었다. 390px에서는 24개 모두 로드됐다. 1280px에서는 측정 시점에 17개가 로드됐다. 2MB 원본 여러 장을 개발 서버가 동시에 넘기는 중이었고, 오류는 아니었다. 스크립트는 git에서 제외된 `artifacts/popular-by-likes/feed-images.mjs`에 있다.
- `npx tsc --noEmit`(`.next/` 밖 오류 0), `npm run lint` 통과, `npm test` 322건 모두 통과(`localhost:1059` 브라우저 테스트 포함).

## 남은 일

1. **배포 뒤에도 이미 퍼진 서명 URL은 만료(1시간)까지 유효하다.** 경로 자체(사용자 ID 폴더)는 바뀌지 않으므로, 이전에 응답을 저장해 둔 사람은 ID를 알고 있다. 완전히 끊으려면 썸네일을 `public_id`나 랜덤 경로로 옮겨야 한다. 데이터 이동이 필요하므로 별도 결정이다.
2. 공개용 작은 결과 그림. 서버가 만들거나(Worker는 디코딩하지 않으므로 생성 작업 쪽에서) 검증된 썸네일을 두면 피드 전송량이 크게 준다.
3. Cloudflare 에지 캐시: 지금은 브라우저 캐시만 쓴다. 에지 캐시(Cache API)를 쓰면 Storage 요청이 더 준다. 다만 비공개 전환 뒤에도 에지에 남는 시간을 같은 5분으로 묶어야 한다.
4. 작가 프로필의 자세 카드도 이제 썸네일을 안전하게 보여 줄 수 있다(`toCreatorWork`는 아직 실루엣). 화면 결정이 필요하다.
5. `creator_works` 커서 동률: `(created_at, id)` 커서는 0012 시그니처 변경이 필요하다. 0012 운영 적용 전에 함께 정한다.
6. 피드 README 색인에 이 문서를 연결하는 일(공유 색인이라 이번 작업에서는 건드리지 않음).
