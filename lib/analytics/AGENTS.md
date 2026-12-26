# lib/analytics/ — 분석 (Mixpanel)

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`browser.ts`(`track`), `server.ts`(`trackServer`), `events.ts`(이벤트 이름·속성), `consent.ts`(이 브라우저의 선택), `account-consent.ts`(계정 저장값과 동기화), `config.ts`, `generation.ts`.

## 규칙
- `browser.ts`는 SDK를 첫 묶음에 넣지 않는다. 허용한 방문자만 화면이 뜬 뒤 받고, 그 전의 기록은 순서와 시각을 지켜 기다렸다 보낸다. `mixpanel-browser`를 정적으로 import하지 않는다.
- 국외 접속은 동의 후에만(`app/api/geo`), 국내는 처리방침 기준 + 언제든 끄기.
- 서버 이벤트는 매번 계정 설정의 동의가 true인지 확인한다. 국내 기본 허용도 브라우저 정책이 계정에 동기화된 뒤 적용한다. 계정 조회 실패·미동기화는 전송하지 않는다. 브라우저에서 동의 변경 저장이 실패하면 현재 방문 동안 거절을 유지한다.
- **계정에 저장된 거부가 우선한다.** 다른 기기의 국내 기본 허용이나 과거 허용으로 풀리지 않고, 로그인한 상태에서 켜기를 눌렀을 때만 풀린다. 버튼을 누른 경우에만 `writeConsent`를 부른다. 국외 무응답은 거부가 아니라 `null`(아직 허용 안 함)로 저장한다. 테스트는 `scripts/test-account-consent.cjs`.
- IP·화면 녹화 수집 안 함. 이벤트 속성에 이메일·자유 입력 텍스트를 넣지 않는다.
- 새 이벤트는 `events.ts`에 정의. 쿠키 정책 표(`app/(app)/policy/cookies`)와 일치.
- 테스트: `scripts/test-analytics.cjs`.
