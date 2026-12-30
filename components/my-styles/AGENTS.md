# components/my-styles/ — 내 그림체 입력 화면

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`style-form.tsx`: `StyleFormShell`(로그인 전·불러오는 중·0036 적용 전 안내)과 `StyleForm`(새 그림체, `style`을 주면 이름·그림 변경과 지우기). 목록은 `app/(app)/my-styles/page.tsx`.

- 학습이 아니라 생성할 때마다 올린 그림을 참고 이미지로 보낸다. 화면에 "학습"이라고 쓰지 않는다.
- 개수 한도는 `lib/drawing-styles.ts` 한 곳(계정당 5개, 그림 1~3장). DB(0036)의 한도와 같이 바꾼다.
- 권한 확인 체크는 새 그림을 넣을 때마다 직접 누르게 한다. 미리 켜 두지 않는다.
- 그림은 본인만 본다. 공개 작품에는 "내 그림체"라는 사실만 나간다(`lib/server/feed.ts`의 `ownStyle`).
