[피드·갤러리 README](README.md) · [QA 백로그 QA-10](../../common/2026-12-05-ai-qa-backlog.md#qa-10-창작마당-공개-작가-프로필)

# QA-10 창작마당 공개 작가 프로필 (2026-12-05)

사용자 결정: 닉네임 + 프로필 사진 + 공개 작품 목록.

## 문제

피드 카드와 상세에서 다른 사람의 작품은 모두 "클릭툰 작가"로 표시됐다. 누가 만든 그림인지 알 수 없었고, 같은 작가의 다른 작품으로 갈 방법도 없었다. 요구사항은 다음과 같다.

- 카드와 상세에서 작가를 알아볼 수 있고, 비로그인 방문자도 작가 프로필로 갈 수 있다.
- 닉네임이 없는 사용자도 이메일이나 인증 ID와 무관한 기본 이름으로 표시된다.
- 프로필에는 공개 작품만 나온다. 닉네임 변경과 비공개 전환·삭제가 바로 반영된다.
- 공개 응답에 이메일, 인증 ID, 비공개 작품, 비공개 프롬프트, 캐릭터 자료가 없다.

## 원인 분석

변경 전 커밋 `56b708b` 기준이다.

- 작가 이름을 저장할 곳이 없었다. DB에는 `auth.users`만 있었고, 공개 이름이나 사진을 담는 테이블이 없었다.
- 화면이 이름을 고정 문자열로 썼다. `components/home/composition-feed.tsx:58`의 `sharedCard`, `components/home/feed-detail.tsx:77,86,89`의 `itemView`가 `mine ? "내 작품" : "클릭툰 작가"`였다.
- 공개 피드 API(`app/api/feed/route.ts`, `lib/server/feed.ts`)는 `owner`를 `mine` 판단에만 쓰고 작가 정보를 내려주지 않았다. `owner`(인증 ID)를 그대로 공개할 수는 없으므로, 공개용 식별자가 따로 필요했다.

## 해결 방안

### 데이터 모델 (`supabase/bootstrap/0012_creator_profiles.sql`)

| 항목 | 내용 |
| --- | --- |
| `creator_profiles` | `user_id`(PK, `auth.users` cascade), `public_id`(랜덤 16진수 10자, unique), `nickname`(선택, `^[가-힣A-Za-z0-9_]{2,12}$`), `avatar_path`(선택, `<public_id>/<랜덤 16자>.webp\|jpg`), `created_at`, `updated_at` |
| 닉네임 중복 | `lower(nickname)` 부분 unique 인덱스. 대소문자만 다른 닉네임도 중복으로 본다. 앱이 NFC로 정규화해 저장한다 |
| `ensure_creator_profiles(uuid[])` | 없는 회원의 행을 만들고 돌려준다(최대 100명). 피드 목록, 상세, 마이페이지가 쓴다. 회원 가입 트리거를 `auth.users`에 걸지 않고 필요할 때 만든다 |
| `creator_works(owner, limit, before)` | `feed_items`(0016)와 같은 규칙으로 한 작가의 공개 작품만 최신순으로 돌려준다. 삭제·비공개 자세와 비공개·미완료 결과는 빠진다. "결과 그림과 함께 공개"한 자세가 보여 주는 결과는 중복으로 넣지 않는다 |
| 백필 | 기존 회원 전원에게 `public_id`를 만든다 |
| `avatars` 버킷 | 공개 읽기, 100KB, `image/webp`·`image/jpeg`만. 쓰기는 서버(service role)만 한다 |

테이블과 함수는 RLS와 `revoke`로 막고, `service_role`만 쓸 수 있다. 브라우저는 Route Handler만 거친다.

### 개인정보 결정

- **공개 식별자는 랜덤 `public_id`.** `gen_random_uuid()`에서 새로 뽑은 값이어서 인증 ID나 이메일로 거꾸로 알아낼 수 없다. URL은 `/creators/{public_id}`다. 닉네임을 바꿔도 링크가 깨지지 않도록 닉네임을 URL에 쓰지 않는다.
- **기본 이름은 "작가 XXXX".** `public_id` 앞 네 글자를 대문자로 쓴다. 닉네임에는 공백을 쓸 수 없고 `작가`로 시작할 수도 없어서, 다른 사람이 기본 이름을 흉내 낼 수 없다.
- **공개 응답은 허용 목록으로 만든다.** 작가는 `PublicAuthor = { id, name, avatar, named }`, 프로필 작품은 `CreatorWork = { kind, id, title, image, createdAt, likes, silhouette }`다(`lib/feed/creator.ts`). 서버 행을 펼쳐 넣지 않고 필드를 하나씩 고른다. 그래서 피드 항목에 새 필드가 생겨도 프로필 응답으로 새지 않는다. `owner`는 서버에서 조회 키로만 쓴다.
- **프로필 작품의 자세 썸네일은 내보내지 않는다.** `pose-thumbs` 경로가 `<user_id>/…`라서 서명 URL에 인증 ID가 드러나기 때문이다. 카드는 대신 실루엣을 그리고, "결과 그림과 함께 공개"한 자세만 결과 그림을 보여 준다.
- **프로필 사진은 공개 버킷 + 공개 URL로 제공한다.**
  - 사진은 원래 공개하려고 올리는 것이다. 서명 URL을 쓰면 카드마다 Storage 요청이 생기고(Worker 하위 요청 한도), 1시간 뒤 만료되며, CDN 캐시도 쓸 수 없다.
  - 경로는 `public_id`와 랜덤 파일명이라 인증 ID가 들어가지 않는다. 바꾸거나 지우면 옛 파일을 삭제한다. 다만 CDN 캐시(`cacheControl` 1일)에는 잠시 남을 수 있다.
  - 버킷 목록 조회 정책이 없으므로 경로를 모르면 파일을 찾을 수 없다.
- **사진은 브라우저가 다시 만들고 서버가 다시 검사한다.** Worker는 CPU 한도 때문에 이미지를 디코딩하지 않는다(`lib/server/AGENTS.md`).
  - 브라우저: 가운데를 정사각형으로 잘라 256px로 줄이고 canvas에서 WebP로 다시 인코딩한다. WebP 인코딩이 없는 Safari에서는 JPEG를 쓴다. 이 과정에서 EXIF·GPS가 빠진다.
  - 서버(`lib/server/avatar-image.ts`): 라벨이 아니라 바이트로 WebP·JPEG인지 판단한다. 크기는 100KB 이하, 가로·세로는 32~1024px만 받는다. 애니메이션과 알 수 없는 WebP 청크는 거부한다. WebP의 EXIF·XMP·ICCP 청크와 VP8X 플래그, JPEG의 APP1~APP15·주석, EOI 뒤에 붙은 바이트를 지운다.
- **탈퇴하면 사진도 지운다.** `app/api/account/delete`가 `avatars/<public_id>/`를 비운다. 프로필 행은 `auth.users` cascade로 지워진다. 0012를 적용하기 전에는 테이블이 없으므로 이 단계를 건너뛴다.
- **개인정보 처리방침에 반영했다.** `app/(app)/policy/privacy/page.tsx`의 수집 항목에 "공개 프로필(선택)"을 넣고, 변경·삭제 방법과 공개 URL 제공을 적었다. **문구는 초안이므로 운영 반영 전에 사용자가 확인해야 한다.**

### 서버·화면

- API
  - `GET /api/creators/[id]`: 프로필 + 공개 작품 24개(`?before=`). noindex, `no-store`.
  - `GET·PATCH /api/profile`: 내 닉네임. 서버가 다시 검사하고, 중복이면 409 `NICKNAME_TAKEN`을 돌려준다.
  - `PUT·DELETE /api/profile/avatar`: 프로필 사진 올리기·지우기.
- 피드: `app/api/feed`와 `feedDetail`이 항목마다 `author`를 붙인다. 조회에 실패하면(0012 미적용 등) `author: null`이고, 카드는 예전처럼 "클릭툰 작가"를 링크 없이 보인다. 0012보다 먼저 배포해도 깨지지 않는다.
- 화면
  - 카드 작가 줄과 상세 머리·원작자 정보에 아바타 + 닉네임 링크(`components/profile/creator-avatar.tsx`)를 넣었다.
  - `/creators/[id]` 페이지(`components/profile/creator-profile-view.tsx`)를 만들었다. 비로그인 공개(`proxy.ts`의 `PUBLIC_PREFIXES`)이고, noindex이며 sitemap에 넣지 않는다. 피드 상세와 같은 저작권 이유다.
  - 마이페이지에 "프로필" 탭(`components/profile/profile-settings.tsx`)을 추가했다.
- 최소 모더레이션: 닉네임 검사(`checkNickname`)를 화면과 서버가 함께 쓴다.
  - 예약어: 클릭툰, 관리자, 운영자, admin, 공식 등. 기본 이름을 흉내 내는 `작가…`도 막는다.
  - 금칙어: 욕설, 성적 표현, 혐오 표현 목록. 숫자와 `_`를 빼고 비교하므로 "씨1발" 같은 변형도 걸린다.

## 측정 방법과 성과

- `scripts/test-creator-profile.cjs`(13개)
  - 닉네임: 길이, 문자, 예약어, 금칙어, NFD→NFC, 대소문자 무시 키.
  - 기본 이름이 `public_id`에서만 나오는지.
  - `PublicAuthor`·`CreatorWork` 키가 정확한지.
  - `/api/creators/[id]` 응답 키, 인증 ID·이메일·숨긴 프롬프트·캐릭터 ID가 없는지, 커서를 그대로 넘기는지.
  - 잘못된 ID와 인증 ID로 조회하면 404인지.
  - 피드가 `author`를 붙이고 `owner`를 숨기는지, 0012 전에도 응답하는지.
  - `PATCH /api/profile`의 검사와 중복(409).
  - WebP·JPEG 메타데이터 제거, PNG·SVG·애니메이션·크기 초과·잘린 파일 거부.
  - 아바타 경로가 `public_id/랜덤`이고 옛 파일을 지우는지.
  - `/creators`가 공개이고 noindex인지.
- `scripts/test-account-delete.cjs`: 탈퇴하면 `avatars/<public_id>/`를 지우고 다른 회원의 사진은 남는지 확인한다. 프로필 조회가 실패하면 탈퇴를 멈추고, 테이블이 없으면(0012 전) 계속 진행하는지도 본다.
- `npx tsc --noEmit`(`.next/` 밖 오류 0), `npm run lint`, `npm test` 283개 통과.
- 브라우저(로컬 `next dev --webpack -p 1066`, 창 폭 500px, 비로그인)
  - 연결된 DB에 0012가 없는 상태에서 확인했다.
    - 피드 카드가 "클릭툰 작가 · 강조 선화 · 2인 구도"를 링크 없이 보였다. API 응답에 `owner` 키는 없었다.
    - `/creators/0123456789`와 `/creators/xyz`는 404, `/api/creators/0123456789`도 404였다. 서버 로그에 "테이블 없음"이 남았다.
    - `/me?tab=profile`은 비로그인일 때 `/login`으로 갔다.
  - 브라우저에서 `fetch`를 가로채 `author`를 넣은 응답으로 확인했다.
    - 카드에 아바타 자리표시와 "작가 3F9A"가 `/creators/3f9a0c1d2e` 링크로 나왔다. 상세 모달 머리에도 같은 링크가 나왔다.
    - 링크를 누르면 `/creators/3f9a0c1d2e`로 이동했다. DB가 없어 404였고, 모달이 잠근 body 스크롤은 풀렸다.
    - 가로 넘침은 없었다(`scrollWidth` 490 ≤ 500).
- **확인하지 못한 것**
  - 로컬 Postgres가 없어 0012와 `_verify.sql`을 실행하지 못했다.
  - 같은 이유로 프로필 페이지 본문, 마이페이지 프로필 탭, 실제 사진 업로드 화면은 브라우저로 보지 못했다.
  - 창 크기 조절이 적용되지 않아 1280px·390px 폭은 확인하지 못했다.
  - 0012 적용 뒤 스테이징 또는 로컬 DB에서 다시 확인해야 한다.

## 남은 일

1. **운영 적용(사용자 승인 필요)**
   - `0012_creator_profiles.sql`을 적용한다. 테이블, 함수 3개, 백필, `avatars` 공개 버킷 생성이 들어 있다.
   - 같은 트랜잭션에서 `_verify.sql`을 이어 붙여 롤백 드라이런으로 `VERIFY_OK`를 먼저 확인한다.
   - 버킷을 대시보드에서 만들려면 같은 설정(public, 100KB, webp·jpeg)으로 만들고 SQL의 `storage.buckets` insert를 건너뛴다.
   - 새 env나 secret은 필요 없다.
2. 개인정보 처리방침 문구를 확인한다(초안).
3. 신고·모더레이션
   - 닉네임은 금칙어 목록만 있고 프로필 사진은 자동 검사가 없다.
   - 필요한 것: 신고 버튼(카드·프로필), 관리자 숨김(예: `creator_profiles.hidden_at`, 닉네임·사진 강제 초기화), 금칙어 목록 운영 관리, 사진 유해성 검사(외부 API는 비용·개인정보 위탁 검토 필요).
4. 기존 공개 피드의 서명 URL에 내부 경로가 드러나는 문제(이번 변경 전부터 있음) — 2026-12-06 공개 이미지 라우트로 해결: [피드 그림 주소의 사용자 ID·캐릭터 ID 없애기](2026-12-06-feed-image-privacy.md)
   - 공개 자세 썸네일의 서명 URL에는 `pose-thumbs/<user_id>/…`가 들어 있다. 피드 카드와 상세가 이 URL을 쓴다. 프로필 응답에서는 뺐지만 피드에는 남아 있다.
   - 결과 그림의 서명 URL에도 `<character_id>/…`가 보인다.
   - 고치려면 공개용 사본을 `public_id` 경로로 두거나 이미지 프록시 라우트를 써야 한다. 별도 결정이 필요하다.
5. 오류 코드 `NICKNAME_*`·`AVATAR_INVALID`의 문구는 `lib/feed/creator.ts`와 라우트에 있다. `lib/ui/friendly-error.ts`로 옮길지는 공용 파일 담당과 정한다.
6. 프로필 페이지 목록은 시간 커서로 넘긴다. 같은 마이크로초에 만든 항목이 경계에 걸리면 하나가 빠질 수 있다. 실사용 영향은 거의 없다.
