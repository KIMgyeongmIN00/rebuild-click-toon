# Supabase pgvector 설계

2026-12-06 전달된 운영 조회에서 pgvector는 아직 활성화되지 않았다. 구현 단계에서 먼저 확장 설치 여부를 확인하고, 롤백 드라이런을 통과한 뒤 승인된 운영 작업으로 적용한다. PostgreSQL 확장 이름은 `vector`다. [Supabase pgvector](https://supabase.com/docs/guides/database/extensions/pgvector)

```sql
select extname from pg_extension;

-- 아직 없을 때의 마이그레이션 초안
create extension if not exists vector with schema extensions;

-- 적용 후 실제 버전과 스키마 확인
select e.extname, e.extversion, n.nspname
from pg_extension e
join pg_namespace n on n.oid = e.extnamespace
where e.extname = 'vector';
```

기존 설치가 다른 스키마에 있으면 설치 위치를 확인해 타입·연산자·연산자 클래스 참조를 맞춘다. 아래는 `extensions` 설치 기준이다.

## 테이블 초안

```sql
create table public.visual_embeddings (
  id uuid primary key default gen_random_uuid(),
  source_kind text not null check (source_kind in ('result','ref','render','pose')),
  source_id uuid not null,
  owner_id uuid,
  corpus text not null check (corpus in ('shared','owner')),
  visibility text not null check (visibility in ('public','operator_curated','private')),
  analysis_version integer not null,
  analysis_json jsonb not null,
  embedding_model text not null,
  embedding extensions.vector(1536) not null,
  created_at timestamptz not null default now(),
  unique (source_kind, source_id, embedding_model),
  check (
    (corpus = 'owner' and owner_id is not null and visibility = 'private')
    or
    (corpus = 'shared' and (
      (source_kind = 'result' and visibility = 'public')
      or (visibility = 'operator_curated' and owner_id is null)
    ))
  )
);

alter table public.visual_embeddings enable row level security;
revoke all on table public.visual_embeddings from public, anon, authenticated;
grant select, insert, update, delete on table public.visual_embeddings to service_role;
```

`source_id`는 객체별 서버 내부 ID다. 예를 들어 같은 캐릭터의 여러 참조 이미지는 각각 고유 ID를 가지며 원본 레코드·R2 매핑과 서버에서 연결한다. 공개 결과물의 소유권 정보가 필요하면 테이블 내부에서만 사용한다. 한 자산·모델에 코퍼스 행 하나를 두고 공개 상태가 바뀌면 이 행의 자격을 재평가한다. 승인된 공용 자산은 운영자 관리 자산으로 따로 등록한다. 사용자 비공개 자산은 운영자 선정으로 공용 승격할 수 없다.

## 검색 RPC 초안

| 함수와 인자 | 권한·후보 조건 |
| --- | --- |
| `public.match_visual_embeddings_owner(query_vector, request_owner, model, version, min_similarity, match_count)` | `corpus = 'owner' AND owner_id = request_owner`. 연결된 원본이 존재하고 현재 소유자도 일치해야 한다. `request_owner`는 인증 세션 또는 작업 DB 행에서만 유도한다. 누락이면 빈 결과를 반환한다. |
| `public.match_visual_embeddings_shared(query_vector, model, version, min_similarity, match_count)` | `corpus = 'shared'`. 현재 공개 자격을 가진 완료 결과물 또는 현재 운영자 승인 목록에 있는 운영 자산만 반환한다. 공개 자격은 기존 공개 이미지 판단과 같은 DB 조건을 쓰고, 공개 자세로 함께 공개된 결과까지 포함한다. |

두 함수의 공통 본문은 다음 순서를 따른다.

```text
현재 원본과 연결해 코퍼스 자격, 모델 및 분석 버전으로 후보 필터링
distance = embedding OPERATOR(extensions.<=>) query_vector
distance <= 1 - min_similarity
ORDER BY embedding OPERATOR(extensions.<=>) query_vector ASC
LIMIT clamp(match_count, 1, 20)
반환 = 내부 후보 id, 검증된 analysis_json, 1 - distance
```

`security definer`, `set search_path = ''`를 지정하고 모든 테이블과 확장 참조에 스키마를 붙인다. 정확한 함수 시그니처별로 `PUBLIC`, `anon`, `authenticated`의 실행 권한을 철회하고 `service_role`에만 부여한다. 브라우저에 벡터·검색 RPC·소유자 ID·캐릭터 ID를 제공하지 않는다. RPC 후보는 서버 안에서만 사용한다. 분석 예시나 이미지 바이트를 모델로 넘기기 직전에도 원본 자격을 재검증한다. 공개 해제·삭제·탈퇴 시 코퍼스 행과 연결을 철회하며 오래된 백필 작업은 적용 직전에 원본 상태를 다시 확인한다. 프롬프트나 로그에는 저장 경로와 타 사용자의 `user_id`, `character_id`를 넣지 않는다.

## HNSW 도입 조건

초기에는 정확 검색을 사용해 기준 점수와 지연을 얻는다. `EXPLAIN (ANALYZE, BUFFERS)`와 실제 쿼리 p95로 병목을 확인하면 공유 코퍼스의 1,536차원 cosine HNSW를 검토한다. 예시 인덱스는 `using hnsw (embedding extensions.vector_cosine_ops) where corpus = 'shared'`다. HNSW가 지원하는 `vector` 최대 2,000차원 이내이며, 쿼리에는 거리 연산자 오름차순과 `LIMIT`가 있어야 한다. HNSW는 모델·버전·공개 조건에 의해 후보 수가 줄 수 있다. 0.8.0 이상에서 iterative scan을 검토하고, 정답 집합과 비교해 누락이 허용 수준인지 확인한다. 소유자별 작은 집합은 `(owner_id, embedding_model, analysis_version)` 필터와 정확 검색을 우선한다. 모델이 바뀌면 벡터 공간을 섞지 않는다. [Supabase 벡터 인덱스](https://supabase.com/docs/guides/ai/vector-indexes) · [HNSW 필터링](https://supabase.com/docs/guides/ai/vector-indexes/hnsw-indexes)

## 부트스트랩 검증

구현 시 다음 번호가 비어 있는지 확인해 `supabase/bootstrap/0013_visual_embeddings.sql`과 `0013_visual_embeddings_verify.sql`을 둔다. verify는 통제된 픽스처로 확장 위치·버전, 차원·유일성·RLS, 두 함수만의 service_role 실행 권한, 다른 소유자 격리, 공개 해제·삭제 즉시 제외, 비공개 운영자 승격 거부, 임계값·모델 버전 필터를 확인한다. 두 파일을 하나의 트랜잭션으로 감싸 `VERIFY_OK` 출력과 `ROLLBACK`을 확인한다. 이 문서의 SQL은 설계 초안이다. [부트스트랩 규칙](../../../../supabase/bootstrap/AGENTS.md)
