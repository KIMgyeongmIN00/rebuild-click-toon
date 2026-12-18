# Supabase Storage에서 R2로 이전

> 2026-12-16 현행 기준. 아래는 이전 당시의 절차와 검증 기록이다. [전환 완료 기록](README.md#상태) 이후에는 [R2 전용 코드](../../../../lib/storage/images.ts)가 이미지 요청을 처리하며 Supabase Storage 폴백은 없다.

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

2026-12-07 운영 재조회에서 총 **1,081개 / 848,838,787바이트**였고, 모든 객체에 Storage 버전이 있었다.

| Supabase 버킷 | 개수 | 바이트 |
| --- | ---: | ---: |
| `avatars` | 0 | 0 |
| `pose-thumbs` | 13 | 106,092 |
| `refs` | 353 | 244,073,193 |
| `renders` | 237 | 90,812,602 |
| `results` | 478 | 513,846,900 |

2026-12-07 운영 계정에서 버킷 API 오류 `10042`를 재현했다. 사용자 승인 후 `Billing Write` 권한이 있는 계정 토큰으로 `r2_paid` 구독을 만들었다. 구독 상태 `Paid`, 기본 요금 $0, `r2.enabled=true` 및 전용 비공개 버킷 `clicktoon-rebuild-images` 생성을 확인했다. 관리 공개 URL은 비활성이고 커스텀 도메인은 0개였다. 0016 매핑 스키마는 롤백 드라이런과 적용 후에 각각 `VERIFY_OK`를 확인했다. [Cloudflare 구독 API](https://developers.cloudflare.com/api/resources/accounts/subresources/subscriptions/methods/create/) · [Cloudflare 구독 활성화 변경 이력](https://developers.cloudflare.com/changelog/post/2026-11-25-activate-pay-as-you-go-cli-mcp/)

## 운영 복사 결과

2026-12-07 복사 시작 시점의 **1,116개, 874,582,582바이트**를 모두 복사했다. R2에서 다시 읽어 객체별 SHA-256·크기·MIME이 원본과 일치함을 확인했고, 끝에서 원본 목록·매핑·R2 목록을 대조했다.

| 버킷 | 원본 | R2 검증 | 검증 바이트 |
| --- | ---: | ---: | ---: |
| `avatars` | 0 | 0 | 0 |
| `pose-thumbs` | 13 | 13 | 106,092 |
| `refs` | 365 | 365 | 253,443,149 |
| `renders` | 244 | 244 | 93,952,718 |
| `results` | 494 | 494 | 527,080,623 |
| 합계 | **1,116** | **1,116** | **874,582,582** |

실패·충돌·실행 중 변경·원본 삭제·R2 초과 객체는 각각 0개였다. 운영 Worker는 지금도 Supabase 원본을 읽는다. 배포와 운영 엣지 검증을 마친 뒤 [전환 절차](#복사-관찰-삭제)에 따라 원본을 정리한다.

## 키 매핑

R2 버킷은 비공개로 두고 Worker에 바인딩한다. 서버에서 객체별 무작위 UUID를 한 번 발급한다. 확장자와 MIME은 실제 파일로 확인하고, 같은 원본을 재시도할 때는 예약한 키를 재사용한다.

| 원본 버킷과 자산 | R2 키 |
| --- | --- |
| `avatars` 프로필 이미지 | `avatars/<object_uuid>.<ext>` |
| `pose-thumbs` 저장 자세 썸네일 | `pose-thumbs/<object_uuid>.<ext>` |
| `refs` 캐릭터 참조·썸네일 | `refs/<object_uuid>.<ext>` |
| `renders` 포즈 렌더 | `renders/<object_uuid>.<ext>` |
| `results` 생성 원본·시연 이미지 | `results/<object_uuid>.<ext>` |
| `results` 목록 썸네일 | `results/<object_uuid>.webp` |

`results`의 목록 썸네일 경로에는 실제로 `<user_id>/<generation_id>.thumb.webp`가 들어 있고 원본·렌더에는 캐릭터 ID가 들어갈 수 있다. R2 키는 이 경로를 이어받지 않는다. 기존 `result_path`, `render_path`, `ref_path`, `thumb_path` 등은 보존한다. 서버 전용 추가 테이블 `image_object_map`은 `(source_bucket, source_path)` 유일 키, `r2_key` 유일 키, 바이트 수·SHA-256·MIME, 원본 버전, 복사 상태와 검증 시각을 가진다. 덮어쓰기 가능한 자산은 현재 키를 새 버전의 키로 교체하고, 누락·삭제 상태를 구분해 삭제한 객체가 fallback으로 되살아나는 일을 막는다. 원본 파일명·경로·소유자 식별자는 응답, 객체 커스텀 메타데이터, 일반 로그에서 제외한다. [결과 썸네일](../../../../lib/server/result-images.ts) · [생성 결과 저장](../../../../lib/generation/run.ts)

## 읽기와 전환

- 공개 피드의 `/api/public-images/{saved|result}/{id}`와 `publicImageUrl()`을 유지한다. 캐시 미스에서 지금처럼 DB 공개 여부를 확인한 뒤 `storageObject()`의 Supabase 스트림 대신 R2 바인딩의 `get()` 스트림을 내보낸다. 이미지 MIME 허용 목록, ETag·304, `nosniff`, 공개 URL만 쓰는 캐시 키를 유지한다. 공개 아바타는 공개 프로필 ID로 자격을 확인하고 버전이 포함된 `/api/public-images/avatar/…`로 제공한다.
- 매핑된 비공개 이미지는 `/api/private-images/{id}`에서 세션과 소유권을 확인한 뒤 `private, no-store`로 응답한다. 기존 미매핑 이미지는 서버 발행 서명 URL로 계속 읽는다. 목록 매핑은 40개씩 조회한다. Worker의 내부 분석과 생성 입력에도 동일한 매핑을 적용한다.
- 공개 이미지 캐시는 현재 브라우저 300초, 엣지 3,600초, stale 60초다. 캐시 적중 시 공개 검사를 건너뛸 수 있으므로 공개 해제·삭제 검증 시 이 유효기간을 고려한다. RAG 자격은 매번 DB에서 검사한다. [공개 Route Handler](../../../../app/api/public-images/%5Bkind%5D/%5Bid%5D/route.ts) · [공개 경로와 TTL](../../../../lib/feed/public-images.ts) · [현재 Storage 접근](../../../../lib/supabase/server.ts) · [R2 Worker API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)

## 복사, 관찰, 삭제

1. `node scripts/copy-image-storage-r2.mjs`로 현재 원본 개수와 용량을 확인한다. `--apply`는 원본을 읽어 SHA-256을 계산하고 private R2에 쓴 다음 R2에서 다시 읽어 크기·MIME·SHA-256을 확인한다. 원본 버전이 같은 시점에만 DB 매핑을 게시한다. 실행 끝에 새 원본 목록과 R2 목록을 다시 대조한다. 재실행은 이미 검증된 매핑도 다시 읽어 해시를 검사한다.
2. 배포가 전환점이다. 바인딩이 있는 Worker에서 신규 쓰기는 R2에 저장한다. 읽기는 매핑된 R2를 먼저 확인하며, 기존 원본에 해당하는 버전이 있거나 아직 미매핑이면 Supabase로 폴백한다. 삭제된 매핑에서 폴백을 차단한다. 복사 중 운영에서 추가·삭제·갱신된 자산을 전환 직전에 다시 대조한다.
3. Worker 배포와 실제 엣지 확인이 끝나면 공개·비공개·생성·다운로드·시연·삭제 경로를 확인한다. 공개 캐시 만료와 기존 서명 URL 만료를 확인하고 폴백 요청을 관찰한다. 최종 목록과 해시가 일치한 검증 대상만 Storage API로 삭제한다. 현재 운영 Worker는 기존 Supabase 원본을 읽으므로 이 단계의 삭제 대상은 0개다.

로컬 Wrangler 미리보기는 별도 R2 바인딩과 가짜 Supabase를 사용했다. R2 이미지 200·ETag 304, 미매핑 원본 폴백 200, 무인증 비공개 이미지 401을 확인했다. 운영 Worker의 엣지와 캐시는 배포 후 검증한다.

매핑 검증 집계다. R2 전체 목록과 객체별 재해시 결과를 별도로 대조한 뒤 이 값이 복사 기준 목록과 맞는지 확인한다.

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

2026-12-07 Cloudflare 가격표 재확인. R2 Standard는 저장 **$0.015/GB-month**, Class B(`GET`·`HEAD`) **$0.36/100만 요청**, Class A(`PUT`·`LIST`) **$4.50/100만 요청**이다. Standard 월 무료 사용량은 10 GB-month, Class A 100만, Class B 1,000만이다. 인터넷 egress 요금은 무료다. Cloudflare는 사용량을 청구 단위로 올림한다. 최신 재조회 약 0.849 GB를 한 달 유지하면 이 스냅샷만으로는 저장 무료 범위 안이다. 계정 전체 무료 한도 잔여량, 월간 실제 요청 수, 최종 청구액은 **미확인**이다. [Cloudflare R2 공식 가격](https://developers.cloudflare.com/r2/pricing/)
