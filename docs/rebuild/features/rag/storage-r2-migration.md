# Supabase Storage에서 R2로 이전

## 운영 인벤토리

2026-12-06 운영 읽기 전용 조회의 전달값이다. 구현 단계에서 같은 쿼리와 페이지 단위 목록 조회로 기준선을 다시 잡는다.

| Supabase 버킷 | 버킷 공개 설정 | 개수 | 용량 |
| --- | --- | ---: | ---: |
| `avatars` | 공개 | 0 | 0 |
| `pose-thumbs` | 비공개 | 10 | 약 83 KB |
| `refs` | 비공개 | 341 | 약 244 MB |
| `renders` | 비공개 | 227 | 약 87 MB |
| `results` | 비공개 | 460 | 약 495 MB |
| 합계 | | **1,038** | **약 826 MB** |

```sql
select b.id as bucket, b.public,
       count(o.id) as object_count,
       coalesce(sum((o.metadata ->> 'size')::bigint), 0) as bytes,
       count(*) filter (where o.id is not null and o.metadata ->> 'size' is null)
         as missing_size_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.id in ('avatars', 'pose-thumbs', 'refs', 'renders', 'results')
group by b.id, b.public
order by b.id;
```

## 키 매핑

R2 버킷은 비공개로 두고 Worker에 바인딩한다. 서버에서 객체별 무작위 UUID를 한 번 발급한다. 확장자와 MIME은 실제 파일로 확인하고, 같은 원본을 재시도할 때는 예약한 키를 재사용한다.

| 원본 버킷과 자산 | R2 키 |
| --- | --- |
| `avatars` 프로필 이미지 | `avatars/<object_uuid>.<ext>` |
| `pose-thumbs` 저장 자세 썸네일 | `pose-thumbs/<object_uuid>.<ext>` |
| `refs` 캐릭터 참조·썸네일 | `refs/<object_uuid>.<ext>` |
| `renders` 포즈 렌더 | `renders/<object_uuid>.<ext>` |
| `results` 생성 원본·시연 이미지 | `results/<object_uuid>.<ext>` |
| `results` 목록 썸네일 | `results/thumbs/<object_uuid>.webp` |

`results`의 목록 썸네일 경로에는 실제로 `<user_id>/<generation_id>.thumb.webp`가 들어 있고 원본·렌더에는 캐릭터 ID가 들어갈 수 있다. R2 키는 이 경로를 이어받지 않는다. 기존 `result_path`, `render_path`, `ref_path`, `thumb_path` 등은 보존한다. 서버 전용 추가 테이블 `image_object_map` 초안은 `(source_bucket, source_path)` 유일 키, `r2_key` 유일 키, 바이트 수·SHA-256·MIME, 원본 버전, 복사 상태와 검증 시각을 가진다. 덮어쓰기 가능한 자산은 현재 키를 새 버전의 키로 교체하고, 누락·삭제 상태를 구분해 삭제한 객체가 fallback으로 되살아나는 일을 막는다. 원본 파일명·경로·소유자 식별자는 응답, 객체 커스텀 메타데이터, 일반 로그에서 제외한다. [결과 썸네일](../../../../lib/server/result-images.ts) · [생성 결과 저장](../../../../lib/generation/run.ts)

## 읽기와 전환

- 공개 피드의 `/api/public-images/{saved|result}/{id}`와 `publicImageUrl()`을 유지한다. 캐시 미스에서 지금처럼 DB 공개 여부를 확인한 뒤 `storageObject()`의 Supabase 스트림 대신 R2 바인딩의 `get()` 스트림을 내보낸다. 이미지 MIME 허용 목록, ETag·304, `nosniff`, 공개 URL만 쓰는 캐시 키를 유지한다. 공개 아바타는 운영에 객체가 생겼는지 재확인하고, 새 조회가 필요하면 공개 프로필 ID로 승인 여부를 확인하는 공개 이미지 라우트를 구현 단계에서 추가한다.
- 비공개 읽기는 서버에서 세션·소유권을 확인하는 이미지 라우트로 바꾼다. 목록은 권한과 매핑을 일괄 조회해 객체별 DB 조회를 줄인다. 응답은 `private, no-store`이며 서명 URL 리다이렉트나 공유 캐시를 쓰지 않는다. 워커의 내부 분석·생성 입력도 동일한 매핑을 통해 읽는다.
- 공개 이미지 캐시는 현재 브라우저 300초, 엣지 3,600초, stale 60초다. 캐시 적중 시 공개 검사를 건너뛸 수 있으므로 공개 해제·삭제 검증 시 이 유효기간을 고려한다. RAG 자격은 매번 DB에서 검사한다. [공개 Route Handler](../../../../app/api/public-images/%5Bkind%5D/%5Bid%5D/route.ts) · [공개 경로와 TTL](../../../../lib/feed/public-images.ts) · [현재 Storage 접근](../../../../lib/supabase/server.ts) · [R2 Worker API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)

## 복사, 관찰, 삭제

1. 페이지 끝까지 원본을 목록화한다. 작업자만 접근하는 매니페스트에 버킷·경로·버전과 바이트 수를 기록하고 키를 선예약한다. 다운로드 스트림으로 SHA-256을 계산하며 R2에 업로드하고 저장한 MIME과 바이트 수를 확인한다. R2에서 다시 읽어 SHA-256을 재계산한다. ETag는 HTTP 조건부 요청에만 쓴다. 검증이 끝난 행만 읽기 전환 대상으로 표시한다.
2. 복사 중 새 쓰기·갱신·삭제는 변경분으로 기록한다. 전환 직전 변경분을 재처리하고 게시 직전에 원본 버전과 삭제 여부를 재확인한다. 관계가 없는 객체도 매니페스트에서 별도로 분류해 시연 파일·썸네일을 빠뜨리지 않는다. 원본 버킷별 개수와 매니페스트의 검증된 R2 개수·바이트 합계를 대조하고, 객체별 SHA-256 불일치는 0건이어야 한다.
3. 실제 읽기 경로를 공개·본인·생성 워커에서 점검한 뒤 R2 우선, 미매핑·유효 객체 유실·일시적 R2 장애에만 Supabase fallback을 켠다. 권한 실패나 삭제 표시는 양쪽에서 404로 처리한다. 이중 읽기 기간 **최소 7일은 제안값**이다. 기간 중 새 쓰기·덮어쓰기·삭제를 양쪽에 반영하고 재시도 로그를 점검한다. 롤백 시 Supabase 우선으로 바꿀 수 있도록 쓰기·삭제 동기화가 따라잡았는지 먼저 검사한다.
4. 마지막 목록·해시 비교 일치, R2 읽기 전용 점검 통과, 연속 관찰 기간 동안 예상 밖 fallback 0건, 생성·다운로드·시연·작품 삭제·회원 탈퇴 확인, 양쪽 쓰기 동기화 대기 0건을 확인한다. 기존 본인 서명 URL 만료도 확인한다. 그 뒤 R2를 단독 읽기·쓰기 경로로 고정하고 보호된 최종 삭제 목록을 생성한다. 구현 단계에서 승인 범위의 검증된 Supabase 원본만 Storage API로 지운다. 삭제 뒤 Supabase 목록과 R2 읽기를 다시 확인한다. 이후 저장소 복구 기준은 검증한 R2 복구본이며 삭제된 Supabase 원본으로는 전환할 수 없다.

매핑 검증 집계 초안이다. R2 전체 목록과 객체별 재해시 결과를 별도로 대조한 뒤 이 값이 복사 기준 목록과 맞는지 확인한다.

```sql
select source_bucket, count(*) as mapped,
       count(*) filter (where copy_state = 'verified'
                         and verified_at is not null and sha256 is not null) as verified,
       coalesce(sum(byte_size) filter (where copy_state = 'verified'), 0) as verified_bytes
from public.image_object_map
where copy_state <> 'deleted'
group by source_bucket
order by source_bucket;
```

## 비용

2026-12-06 확인. R2 Standard는 저장 **$0.015/GB-month**, Class B(`GET`·`HEAD`) **$0.36/100만 요청**, Class A(`PUT`·`LIST`) **$4.50/100만 요청**이다. Standard 월 무료 사용량은 10 GB-month, Class A 100만, Class B 1,000만이다. 인터넷 egress 요금은 무료다. Cloudflare는 사용량을 청구 단위로 올림한다. 약 0.826 GB를 한 달 유지하면 이 스냅샷만으로는 저장 무료 범위 안이다. 계정 전체 무료 한도 잔여량, 월간 실제 요청 수, 최종 청구액은 **미확인**이다. [Cloudflare R2 공식 가격](https://developers.cloudflare.com/r2/pricing/)
