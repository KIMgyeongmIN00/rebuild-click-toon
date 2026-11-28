# lib/analytics/ — 분석 (Mixpanel)

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`browser.ts`(`track`), `server.ts`(`trackServer`), `events.ts`(이벤트 이름·속성), `consent.ts`, `config.ts`, `generation.ts`.

## 규칙
- 국외 접속은 동의 후에만(`app/api/geo`), 국내는 처리방침 기준 + 언제든 끄기.
- IP·화면 녹화 수집 안 함. 이벤트 속성에 이메일·자유 입력 텍스트를 넣지 않는다.
- 새 이벤트는 `events.ts`에 정의. 쿠키 정책 표(`app/(app)/policy/cookies`)와 일치.
- 테스트: `scripts/test-analytics.cjs`.
