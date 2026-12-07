루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# lib/storage/ — 이미지 저장소

`presign.ts` — 결과 업로드용 presigned URL(예전 외부 워커 구조용). 현재 앱 코드에서 쓰는 곳이 없다 — 지우거나 다시 쓰기 전에 사용자 확인.

- `images.ts`는 Worker `CLICKTOON_IMAGES`에 연결한다. 새 이미지는 무작위 UUID 키로 저장하고 0016 `image_object_map`에 논리 경로·MIME·크기·SHA-256을 기록한다. 매핑과 애플리케이션 경로는 서버에서만 취급한다.
- 파일을 쓸 때 전용 함수를 사용한다(`uploadImage`, `copyImage`, `removeImages`). DB에 등록하지 못한 키와 교체·삭제가 실패한 R2 키는 운영 점검 대상이다. 삭제 마커를 먼저 저장해 이전 Supabase 객체가 폴백으로 다시 보이는 것을 막는다.
- `readImage`·`downloadImage`는 권한을 이미 검증한 서버 경로에서 부른다. 매핑이 없거나 복사된 R2 객체를 읽을 수 없으면 원본 Supabase Storage를 읽을 수 있다. R2에서 새로 쓴 파일에는 같은 Supabase 버전이 없다.
- 본인 목록은 `imageUrls`로 묶어 조회한다. 매핑된 주소는 본인 확인을 거치는 `/api/private-images/<매핑 UUID>`다. 이전 중 아직 매핑되지 않은 파일과 바인딩 없는 로컬 실행에서는 기존 서명 URL을 사용한다. 공개 주소는 `/api/public-images/…`만 사용한다.
- 모의 읽기·쓰기·권한·삭제 테스트는 `scripts/test-image-storage.cjs`, DB 계약 검증은 `supabase/bootstrap/0016_image_object_map_verify.sql`.
