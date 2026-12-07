루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# lib/supabase/ — DB 클라이언트 · 세션

| 파일 | 하는 일 |
| --- | --- |
| `server.ts` | `serverSupabase()`(service role, 캐시), 논리 버킷 이름 상수 `REF_BUCKET="refs"`·`RESULT_BUCKET="results"`(`image_object_map.source_bucket` 값이며 Supabase Storage 버킷이 아니다) |
| `browser.ts` | 브라우저 클라이언트(anon) — 인증·읽기 전용 |
| `session.ts` | `getSessionUser()` — 라우트 인증 |

## 규칙
- service role 클라이언트는 서버에서만. 브라우저 클라이언트로 쓰기 금지.
- **Supabase Storage를 쓰지 않는다.** 이미지 읽기·쓰기는 `lib/storage/images.ts`(R2)만 사용한다. `signedUrl`·`signedUrls`·`storageObject`는 삭제했고 `scripts/test-no-supabase-storage.cjs`가 되살아남을 막는다. 공개 이미지는 `/api/public-images`에서만 제공한다.
