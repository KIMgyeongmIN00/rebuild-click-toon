[AGENTS.md](AGENTS.md)

# R2 전용 이미지 저장소 (Supabase Storage 의존 제거)

2026-12-07, 브랜치 `feat/r2-only-storage`. 운영 DB·R2·Storage는 건드리지 않았고 배포·병합·푸시도 하지 않았다.

## 원인
운영 Worker는 이미 R2 바인딩을 갖고 있고 1,116개 객체가 크기·SHA-256 검증을 거쳐 복사되어 `image_object_map`에 연결되어 있다. 그런데 코드에는 Supabase Storage 폴백이 남아 있었다. 매핑이 없거나 R2에서 못 읽으면 Supabase 원본을 읽고, 바인딩이 없으면(`next dev`) 업로드·삭제·서명 URL이 모두 Supabase Storage로 갔다. 이 상태에서는 원본을 지우면 일부 경로가 깨질 수 있다.

## 변경
| 영역 | 변경 |
| --- | --- |
| `lib/storage/images.ts` | 모든 Supabase Storage 호출 제거. 매핑 없음·`deleted`·R2 객체 없음은 404, `downloadImage`는 오류. 바인딩 없으면 명확한 오류(`CLICKTOON_IMAGES binding is missing`). `imageUrls`는 `/api/private-images/<id>` 또는 null(서명 URL 없음). `removeImages`는 삭제 마커 → R2 삭제 → `r2_key` 비움. `source_version` 폴백 제거 |
| `lib/supabase/server.ts` | `signedUrl`·`signedUrls`·`storageObject` 삭제(다른 사용처 없음 확인) |
| `lib/storage/presign.ts` | 삭제(가져오는 곳 없음) |
| `lib/server/account-object-cleanup.ts` | `storage.list` 제거. 폴더는 `image_object_map`의 논리 경로 접두사로 찾아 `removeImages`로 삭제. 실행당 폴더 8·객체 100·폴더 배치 100, 큐 의미(0015)는 그대로 |
| `next.config.ts` | 개발 모드에서 `initOpenNextCloudflareForDev()`로 `wrangler.jsonc`의 로컬 R2 시뮬레이터를 붙임. 새 의존성 없음(`@opennextjs/cloudflare`가 이미 있음) |
| `scripts/copy-image-storage-r2.mjs` | 헤더와 `scripts/AGENTS.md`에 기록용 일회성 이전 도구로 표시 |
| 문서 | `lib/storage`·`lib/supabase`·`lib/server`·`scripts`·`app/api`·`lib`·`supabase/bootstrap` 의 AGENTS.md |
| 테스트 | 새 `test-no-supabase-storage.cjs`, 공용 인메모리 R2·매핑 가짜 `fake-image-store.cjs`, 기존 테스트의 Supabase Storage 모의를 R2 경로 단언으로 교체 |

계정 폴더 정리를 "R2 접두사 목록"이 아니라 매핑 테이블로 한 이유: R2 키는 `<bucket>/<무작위 UUID>.<ext>`라 계정 폴더 접두사가 키에 없다. 논리 경로는 `image_object_map.source_path`에만 있다. 따라서 `scripts/r2-rest.mjs`는 바꾸지 않았다. 삭제된 행은 `copy_state='deleted'`로 남아(읽기 404) 객체가 남아도 서빙되지 않는다.

## 완료 체크리스트와 검증 방법
a. 정적 검색: `scripts/test-no-supabase-storage.cjs`가 `app/ lib/ components/ proxy.ts`에서 `storage.from(`·`createSignedUrl`·`createSignedUploadUrl`·`/storage/v1/object`·`.storage` 사용을 찾아 있으면 실패. 허용 목록은 이전 도구(스캔 폴더 밖)뿐. 삭제된 헬퍼가 되살아나지 않는지도 확인.

b. 기능별 R2 전용 경로와 증명 테스트

| 기능 | 증명 |
| --- | --- |
| 공개 피드·인기·작가·상세 이미지 | `test-public-image-privacy.cjs`: 공개 페이로드는 저장소 조회 0건, `/api/public-images`는 R2에서만 읽고 비공개·매핑 없음·`deleted`·객체 없음은 404 |
| 본인 비공개 이미지 | `test-image-storage.cjs` "private mapped links…": 본인만, `private, no-store`, 타인 404 |
| 캐릭터 참조 업로드·from-concept·adopt-concept | 모두 `uploadImage`/`downloadImage`/`removeImages`만 호출(`test-no-supabase-storage`의 정적 검사). 헬퍼 동작은 `test-image-storage.cjs` "upload then map then read…" |
| 렌더 업로드·결과 업로드(`generate`, `lib/generation/run.ts`) | 같은 헬퍼 + 정적 검사. `test-generation-resource-security.cjs`·`test-beta-quota.cjs`는 헬퍼 경계에서 라우트 동작만 확인(운영 R2 쓰기는 미검증, 아래 참조) |
| 결과 썸네일 | `test-result-thumbs.cjs`: 목록 링크는 매핑 조회 2회로 `/api/private-images/<id>`, 썸네일 없으면 null |
| 저장 자세 썸네일 | `test-saved-poses-api.cjs` + 공개는 `test-public-image-privacy.cjs` |
| 아바타 업로드·교체·삭제 | `test-creator-profile.cjs`: 교체 시 이전 R2 객체 삭제와 `deleted` 표시, 새 객체 존재, 삭제 시 R2 비어 있음 |
| RAG 참조 읽기 | `test-visual-rag.cjs`: 참조 그림을 `image_object_map` → R2로만 읽음(Supabase Storage 엔드포인트 모의 제거). `test-image-storage.cjs` "curated…": 큐레이션 키 R2 직접 읽기, 잘못된 키·바인딩 없음은 오류 |
| 회원 탈퇴 정리 | `test-account-delete.cjs`: 폴더의 R2 객체 삭제와 행 `deleted`, 타인 객체 유지, R2 실패 시 키 유지·재시도, 100개 배치 재개 |

c. `npx tsc --noEmit`, `npx eslint app lib components scripts types proxy.ts next.config.ts`, `npm test`: 모두 통과(수치는 커밋 보고 참조). 전체 `npm run lint`는 `.open-next` 빌드 산출물 때문에 실패하는 기존 문제가 있어 다루지 않았다.

로컬 개발 경로: `getPlatformProxy`로 `wrangler.jsonc`의 `CLICKTOON_IMAGES`에 로컬 put/get/delete가 동작함을 확인.

## 검증하지 못한 것
- 로그인한 사용자로 운영(또는 로컬 `next dev`)에서 실제 업로드·교체·삭제를 하는 흐름. 이 작업 트리는 `node_modules`가 심볼릭 링크라 Turbopack이 `next`를 찾지 못해 `next dev` 화면 검증을 못 했다. `next.config.ts` 로딩만 오류 없이 확인.
- 유료 생성으로 R2 전용 읽기(참조·렌더 읽기와 결과 저장)를 끝까지 도는 일. 유료 AI 호출은 하지 않았다.
- 운영 `account_object_cleanup` 실행(실제 QStash reap)과 운영 R2의 실제 삭제.
- 운영 `image_object_map`에 Supabase 전용(매핑 없음) 이미지가 남아 있는지. 있다면 이제 404다. 원본 삭제 전에 운영 DB에서 매핑 없는 경로 수를 조회해야 한다(읽기 전용, 사용자 승인 후).
- `scripts/seed-demo.mjs`(Supabase Storage에 올림)와 `scripts/backfill-visual-embeddings.mjs`(매핑 없을 때 Supabase 원본 읽기)는 앱 밖 도구라 이번에 바꾸지 않았다. 시연 큐(`lib/jobs/demo.ts`)는 R2·매핑에 `_demo/*`가 있어야 동작한다.
- `supabase/migrations`·`bootstrap`의 SQL은 적용 기록이라 고치지 않았고, `storage.*`를 참조하는 검증은 원본 삭제 후 실행 불가(`supabase/bootstrap/AGENTS.md`에 표시).

## 로그인 세션 확인 (운영, 2026-12-07)

Orca 격리 브라우저 프로필에서 실제 계정으로 로그인하고, 같은 세션의 `fetch`로 API를 호출했다. 유료 생성은 호출하지 않았다.

| 흐름 | 결과 | 확인 |
| --- | --- | --- |
| 프로필 사진 업로드 | 200, `avatar`가 새 주소를 가리킴 | 새 주소 200 `image/webp` |
| 프로필 사진 교체 | 200 | 이전 파일 `deleted`, R2 객체 확인 대상 |
| 프로필 사진 삭제 | 200, `avatar: null` | 매핑 `deleted` |
| 캐릭터 등록(정면 PNG) | 200 | 레퍼런스 `refs/…png` `verified`, 세션에서 `image/png` 200 |
| 비공개 자세 썸네일 저장 | 201 | `pose-thumbs/…webp` `verified`, 세션에서 `image/webp` 200 |
| 비로그인 비공개 썸네일 | 401 | 차단 |
| 기존 본인 생성 결과 | 썸네일 `image/webp` 200, 결과 `image/png` 200 | 세션 |
| 캐릭터·자세 삭제 | 200 | 목록에서 사라짐 |

### 발견한 것
1. **삭제한 사진이 엣지 캐시에 남는다.** R2 객체와 매핑은 지워졌지만, 삭제 뒤의 공개 주소가 `cf-cache-status: HIT`로 200을 주었다(`s-maxage` 3600초 + `stale-while-revalidate` 60초). 설계상 공개 취소 지연과 같은 창이다. 탈퇴·사진 삭제 후 보이는 시간을 줄이려면 캐시 제거(purge)가 필요하다. 결정 필요.
2. **브라우저 `max-age`가 코드 값과 다르다.** 코드는 `max-age=300`인데 응답은 `max-age=14400`이었다. 원인은 아직 확인하지 못했다.
3. **캐릭터·자세 삭제는 소프트 삭제다.** `deleted_at`만 찍고 R2 객체와 매핑은 그대로 둔다. 기존 동작과 같다. 객체 정리는 탈퇴 정리 작업에서만 한다.
4. **잘못된 입력이 400이 아니라 500이다.** `gender: "unknown"`처럼 스키마에 없는 값이 `characterMetaSchema.parse`에서 던져져 내부 오류가 되었다. 검증 실패는 400으로 바꿔야 한다.

### 확인하지 못한 것
- 생성 직후 결과 썸네일 생성(유료 생성이 필요하다).
- 탈퇴 정리 실행(실제 계정 삭제이므로 하지 않았다).
- 사용자 브라우저에서 보는 화면 확인(API 응답과 이미지 바이트로만 확인했다).
