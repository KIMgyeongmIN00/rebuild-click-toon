루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# lib/storage/ — 이미지 저장소(R2 전용)

이미지는 Supabase Storage를 쓰지 않는다. 읽기·쓰기·삭제·링크 모두 R2(`CLICKTOON_IMAGES`)와 DB의 `image_object_map`(0016)만 거친다. `scripts/test-no-supabase-storage.cjs`가 `app/`·`lib/`·`components/`·`proxy.ts`에서 `storage.from(`·`createSignedUrl`·`createSignedUploadUrl`·`/storage/v1/object`를 찾으면 실패시킨다. 예외는 기록용 이전 도구 `scripts/copy-image-storage-r2.mjs`뿐이다.

- `images.ts`가 유일한 진입점이다. 새 이미지는 무작위 UUID 키로 저장하고 `image_object_map`에 논리 경로·MIME·크기·SHA-256을 기록한다. 매핑과 애플리케이션 경로는 서버에서만 취급한다.
- 파일을 쓸 때 전용 함수를 사용한다(`uploadImage`, `copyImage`, `removeImages`). DB에 등록하지 못한 키와 교체·삭제가 실패한 R2 키는 운영 점검 대상이다. 삭제는 먼저 `copy_state='deleted'` 마커를 남긴 뒤 R2 객체를 지우고 `r2_key`를 비운다. 마커가 있으면 객체가 남아 있어도 읽히지 않는다.
- `readImage`·`downloadImage`는 권한을 이미 검증한 서버 경로에서 부른다. 매핑이 없거나 `deleted`이거나 R2에 객체가 없으면 404(`EMPTY_IMAGE`)이고, `downloadImage`는 오류를 돌려준다. 다른 저장소로 넘어가지 않는다. `readImageRevision`은 같은 조건에서 바이트와 리비전(R2 키)·SHA-256을 함께 돌려준다(자동 색인이 저장 직전 파일 교체를 확인하는 데 쓴다).
- `readStoredImage`는 소유자를 확인하지 않고 매핑 ID로 읽는다. 관리자 라우트(`app/api/admin/images/[id]`)에서만 부른다. 비공개 이미지 응답 헤더는 `private-image-response.ts`에서 본인용 라우트와 함께 쓴다.
- `downloadCuratedImage`는 서비스 카탈로그의 `curated/<uuid>.<png|jpg|jpeg|webp>` 키만 R2에서 바로 읽는다.
- 링크: 본인 목록은 `imageUrls`·`imageUrl`로 묶어 조회하고, 값은 `/api/private-images/<매핑 UUID>`다. 매핑이 없거나 `verified`가 아니면 null(`imageUrl`은 오류). 공개 주소는 `/api/public-images/…`만 사용한다. 서명 URL은 없다.
- R2 바인딩이 없으면(`r2Bucket()`) 명확한 오류를 던지거나(읽기·업로드·삭제) 실패 결과를 돌려준다. 로컬 `next dev`는 `next.config.ts`의 `initOpenNextCloudflareForDev()`가 `wrangler.jsonc`의 로컬 R2 시뮬레이터(`.wrangler/state`)를 붙인다. 로컬 R2는 비어 있으므로 이미지는 앱에서 새로 올려야 보인다. **`.env.local`이 운영 DB를 가리킬 때는 `npm run dev:prod-images`를 쓴다**(`wrangler.prod-images.jsonc`, 실제 버킷 연결. Cloudflare 토큰은 [scripts/AGENTS.md](../../scripts/AGENTS.md)의 배포와 같은 방법으로 넘긴다). `npm run dev`로 만든 이미지는 이 컴퓨터에만 있어 운영 웹에서 깨져 보인다. 실제 버킷에 연결하면 올리기·바꾸기·지우기가 운영에 그대로 반영된다.
- `mappedFolderPaths`는 계정 폴더(논리 경로 접두사)를 `image_object_map`에서 찾는다. R2 키는 불투명 UUID라 R2 접두사 목록으로는 계정 폴더를 찾을 수 없다.
- 모의 읽기·쓰기·권한·삭제 테스트는 `scripts/test-image-storage.cjs`, 공용 인메모리 R2·매핑 가짜는 `scripts/fake-image-store.cjs`, DB 계약 검증은 `supabase/bootstrap/0016_image_object_map_verify.sql`.

`card-image.ts`는 공개 작품 카드용 640px WebP를 Cloudflare Images(`CARD_IMAGES`)로 만든다. 저장하지 않고 Worker 캐시에만 둔다. 크기를 더하면 크기마다 변환이 따로 과금된다. 바인딩 이름을 `IMAGES`로 바꾸지 않는다(`/_next/image`가 쓰게 된다). [설명](../../docs/rebuild/features/feed/2026-12-27-feed-image-transfer.md)

생성 복구는 `readImage`의 `strict: true`로 R2 조회 오류를 전파한다. 일시 장애는 404나 반환의 근거로 삼지 않는다.

캐릭터 직접 등록과 컨셉아트 등록의 허용 형식(PNG·JPEG·WebP)과 10 MiB 한도는 `lib/storage/character-upload.ts`에서 공유한다.
