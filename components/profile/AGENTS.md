# components/profile/ — 작가 공개 프로필

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`creator-avatar`(둥근 사진·자리표시, `AuthorLink` = 사진 + 이름 → `/creators/{id}`), `creator-profile-view`(`/creators/[id]` 본문: 닉네임·사진·공개 작품 24개씩 무한 스크롤, 로딩 스켈레톤, 실패 시 다시 불러오기), `profile-settings`(마이페이지 > 프로필: 사진 올리기·지우기, 닉네임).

## 규칙
- 작가는 `PublicAuthor.id`(랜덤 `public_id`)로만 가리킨다. 이메일·사용자 ID를 화면이나 링크에 쓰지 않는다.
- 프로필 사진은 브라우저가 가운데 정사각형 256px로 다시 그려(WebP, 안 되면 JPEG) 보낸다. 서버가 다시 검사하고 메타데이터를 지운다(`lib/server/avatar-image.ts`).
- 닉네임 검사는 `lib/feed/creator.ts`의 `checkNickname`을 화면과 서버가 같이 쓴다. 최종 판단과 중복 확인은 서버.
- 작품 카드는 `/feed/{id}`로 연다. 비공개·삭제된 작품은 응답에 없다.
