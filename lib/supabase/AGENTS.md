# lib/supabase/ — DB 클라이언트 · 세션

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
| `server.ts` | `serverSupabase()`(service role, 캐시), 버킷 상수 `REF_BUCKET="refs"`·`RESULT_BUCKET="results"`, `signedUrl`, `signedUrls`(일괄) |
| `browser.ts` | 브라우저 클라이언트(anon) — 인증·읽기 전용 |
| `session.ts` | `getSessionUser()` — 라우트 인증 |

## 규칙
- service role 클라이언트는 서버에서만. 브라우저 클라이언트로 쓰기 금지.
- 비공개 버킷 파일은 `signedUrl`로만 내보낸다.
- **목록은 `signedUrls`(한 번에 서명)를 쓴다.** 행마다 `signedUrl`을 부르면 Worker 서브요청이 행 수만큼 늘어 한도(Workers Free 50)를 넘고 목록 전체가 500이 된다.
