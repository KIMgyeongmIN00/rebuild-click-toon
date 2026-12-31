루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# lib/server/ — 서버 읽기 · 검증

| 파일 | 하는 일 |
| --- | --- |
| `ai-call-tracking.ts` | OpenAI 요청 시도별 메타데이터와 표준 추정 비용을 관리자 전용 Supabase 장부에 기록. 호출 재시도 내부에서 감싸고 원문·이미지·벡터는 기록하지 않는다. |
| `feed.ts` | 생성 기록의 저장 장면에서 설정 읽기(없는 값은 null), `/feed/{id}`용 공개 항목(비공개·삭제면 null), 작가 페이지 `creator_works_page_v2`의 시각·작품 ID 커서 |
| `feed-page.ts` | 공개 피드 한 페이지(`feed_items_v2`, 0034 전이면 `feed_items`). `/api/feed`와 홈이 함께 쓴다. `viewer`가 null이면 비회원이 보는 값 |
| `work-genre.ts` | 작품 장르 저장(공개할 때 첫 캐릭터의 장르로 채우고, 작가가 고른 값이 우선)과 따라 만들기 기록(`record_generation_follow`). 0034가 없거나 실패해도 공개·생성은 그대로 된다 |
| `home-feed.ts` | 홈 HTML에 넣는 첫 페이지(주소의 정렬·기간·장르)(내 좋아요 포함)와 예시 사용 횟수. 요청 사이에 캐시하지 않는다. 실패·3초 초과면 null |
| `service-policy.ts` | 화면에 보일 무료 생성 정책(0031). 1분 보관, 실패하면 마지막 값. 차감·제한 판단에는 쓰지 않는다 |
| `composition-counts.ts` | 최근 7일 "이 구도로 만들기" 횟수 |
| `saved-poses.ts` | 자세 저장 입력 검증(브라우저와 같은 스키마), 원작자 설명. 본인 화면은 `toEntries`(썸네일 주소 일괄 조회), 공개 응답은 `toPublicEntry`(공개 이미지 라우트, 스토리지 요청 없음) |
| `character-access.ts` | 다른 회원이 공유했고 내가 담은 캐릭터 조회(0038 `shared_characters_for`). 내 캐릭터에 없는 ID만 묻고, 0038이 없으면 빈 목록. 생성 가능 여부의 최종 판단은 DB가 한다 |
| `shared-characters.ts` | 공유 캐릭터를 화면에 보일 때: 담은 목록, 남의 공유 캐릭터 하나, 공개 작품의 등장 캐릭터(`workCast`). 소유자 ID·저장 경로·만든 사람의 메모는 내보내지 않는다 |
| `public-images.ts` | `/api/public-images/{saved\|result\|avatar\|character}/{id}`가 내보낼 파일 위치. 지금 공개인 항목만(공개 결과, 또는 "결과 그림과 함께 공개"한 자세가 보여 주는 결과) |
| `stored-images.ts` | 관리자용 전체 이미지 목록(`image_object_map`의 삭제되지 않은 행, 저장 시각·ID 커서). 부르기 전에 `isAdmin`을 확인한다. 소유자·저장 경로는 내보내지 않는다 |
| `creators.ts` | 작가 프로필 조회(`ensure_creator_profiles`, 0012), 피드 항목 작가 붙이기, 버전이 붙은 아바타 공개 이미지 경로. 실패하면 작가 없이(링크 없는 "클릭툰 작가") |
| `avatar-image.ts` | 프로필 사진 검사: WebP/JPEG 바이트만, 32~1024px, 100KB, 애니메이션 거부, EXIF·XMP·ICC·주석 제거(Worker는 디코딩하지 않는다). 크기 검사를 바꿔 자동 색인(`lib/rag/index-image.ts`)도 같은 정리 함수를 쓴다 |
| `account-object-cleanup.ts` | 탈퇴 트랜잭션(0015)이 남긴 파일 큐를 서명된 QStash reap에서 처리. 폴더는 `image_object_map`의 논리 경로 접두사로 찾아 `removeImages`(삭제 마커 → R2 객체 삭제 → `r2_key` 비움)로 지운다. 실행당 폴더 8·객체 100·폴더 배치 100으로 제한하고, 오류면 큐에 남겨 다음 실행에서 재시도. Supabase Storage는 쓰지 않는다 |
| `result-feedback.ts` | 결과 피드백(0021): 생성 완료 뒤 실행 기록(`audit.rag`·`audit.preAnalysis`)으로 검색 사용 여부 저장(`record_generation_rag`), 사진 분석 행 생성(1.5초 제한), 0021 미적용 판별. 절대 throw하지 않고 로그에는 코드만 |
| `result-images.ts` | 생성 결과의 원본·목록 썸네일 주소(원본과 썸네일을 각각 일괄 조회), 썸네일 경로 `results/<owner>/<id>.thumb.webp`, 업로드 검증(WebP ≤120KB) |

## 결과 썸네일
- Worker는 이미지를 디코딩하지 않는다(CPU 한도). 썸네일은 목록에서 원본을 처음 본 브라우저가 만들어 올린다(`components/result-thumb.tsx`). 없으면 `thumb_url`이 null이고 원본을 보여 준다.
- 썸네일은 본인 목록(내 작품·캐릭터 상세·사용 내역·자세 저장 창)에서만 쓴다. 브라우저가 만든 파일이므로 공개 피드에는 쓰지 않는다.
- 작품 삭제(`DELETE /api/generations/[id]`)와 회원 탈퇴 파일 큐가 썸네일을 지운다. 0015는 `generations.result_path`와 `results/<owner>/`·`results/<character_id>/`를 큐에 기록한다. 결과와 입력 렌더는 만든 회원의 폴더(`<owner>/`)에 저장한다. 그 전 그림은 `<character_id>/`에 있다. 다른 회원의 작품에 쓰인 캐릭터의 원본 그림은 탈퇴해도 지우지 않는다(0038).

## 규칙
- Server only. 공개 여부 확인 없이 다른 사람 데이터를 돌려주지 않는다.
- **공개 응답(피드·인기 차트·피드 상세·작가 프로필·공개 자세)에는 서명 URL을 넣지 않는다.** 경로에 소유자 인증 ID(`pose-thumbs/<user_id>/…`)나 캐릭터 ID(`results/<character_id>/…`)가 들어 있다. `publicImageUrl()`(`lib/feed/public-images.ts`)을 쓴다(`scripts/test-public-image-privacy.cjs`).

- 서버 실패 로그는 `log.ts`의 `logFailure`를 쓴다. 오류 객체를 `console.error`에 그대로 넣지 않는다.

`logFailure`는 `lib/observability/failures.ts` 목록에 있는 실패만 고정된 이름으로 `reportHandledError`에 전달한다. 오류 원문·로그 문맥은 외부 보고에 섞지 않는다.
