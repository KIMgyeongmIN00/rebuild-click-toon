# Supabase pgvector

`0013_visual_embeddings.sql`에서 PostgreSQL `vector` 확장을 `extensions` 스키마에 설치하고, `text-embedding-3-small`의 기본 출력인 1,536차원 벡터를 저장한다. [Supabase pgvector](https://supabase.com/docs/guides/database/extensions/pgvector) · [0013 마이그레이션](../../../../supabase/bootstrap/0013_visual_embeddings.sql)

## 저장과 원본 자격

| DB 객체 | 저장과 역할 |
| --- | --- |
| `visual_embeddings` | `source_kind`·`source_id`·`source_path`, 소유자, 코퍼스·공개 자격, 분석 버전·검증 JSON, 임베딩 모델·벡터, 생성 시각. 자산·모델 조합당 한 행이며, 길이 1,536과 0이 아닌 벡터를 강제한다. 소유자가 탈퇴하면 해당 회원의 공개·비공개 벡터를 함께 지운다. |
| `visual_rag_curated_assets` | 운영자가 별도 등록한 비공개 R2 객체의 ID, 키, 사용 여부. 키는 `curated/<UUID>.<ext>` 형식이며 이미지를 교체할 때 새 키를 등록한다. 사용자 원본의 R2 매핑은 이 목록과 별개다. |
| `visual_embedding_sources` | 백필과 라이브 검색이 공유하는 원본 자격 뷰. 리소스 종류·ID·버킷·논리 경로·소유자·코퍼스·공개 자격을 현재 행에서 계산한다. |

두 테이블에 RLS를 켜고 테이블과 뷰에 접근할 수 있는 API 역할을 `service_role`로 제한한다. 논리 경로는 자산의 현재 참조와 비교하기 위해 저장한다. 원본 교체, 삭제, 공개 자격 상실, 운영자 승인 취소 시 기존 벡터가 검색에서 즉시 제외된다. 원본 교체 시 새 경로로 재분석한다. 공개 자격만 변경된 경우 백필이 코퍼스 기록을 다시 맞춘다.

## 검색 RPC

| RPC | 후보 조건 |
| --- | --- |
| `match_visual_embeddings_owner` | 인증 세션이나 작업 DB 행에서 구한 `p_owner`와 현재 원본 소유자, 벡터 소유자가 모두 일치한다. 비공개 결과·자세 썸네일과 본인 렌더·캐릭터 참조를 검색한다. 소유자가 없으면 빈 결과를 반환한다. |
| `match_visual_embeddings_shared` | 현재 공개된 완료 결과물 또는 활성 상태의 운영자 자산을 검색한다. 결과 자체의 공개와 삭제되지 않은 본인 자세의 `with_image` 공개를 인정한다. |

공통 인자는 `p_query`, `p_model`, `p_version`, `p_min_similarity`, `p_match_count`다. 모델·분석 버전과 현재 자격이 일치하는 후보의 코사인 유사도를 계산해 임계값 이상만 높은 순으로 반환한다. 동률은 원본 종류와 ID 순으로 정리하며 개수는 1~20개로 제한한다. 벡터 차원이 다르거나 노름이 0이면 빈 결과를 반환한다.

두 RPC에는 `security definer`와 빈 `search_path`를 지정하고 실행 권한을 `service_role`에만 부여한다. 반환값은 `source_kind`, `source_id`, `source_path`, `analysis_json`, `similarity`이며 서버에서만 쓴다. 분석 예제나 이미지 바이트를 모델에 전달하기 직전에 원본 자격을 재검증한다. 벡터, 논리 경로와 소유자 식별자를 공개 응답에 넣지 않는다.

## HNSW 도입 조건

초기에는 정확 검색을 사용해 기준 점수와 지연을 얻는다. `EXPLAIN (ANALYZE, BUFFERS)`와 실제 쿼리 p95로 병목을 확인하면 공유 코퍼스의 1,536차원 cosine HNSW를 검토한다. 예시 인덱스는 `using hnsw (embedding extensions.vector_cosine_ops) where corpus = 'shared'`다. HNSW가 지원하는 `vector` 최대 2,000차원 이내이며, 쿼리에는 거리 연산자 오름차순과 `LIMIT`가 있어야 한다. HNSW는 모델·버전·공개 조건에 의해 후보 수가 줄 수 있다. 0.8.0 이상에서 iterative scan을 검토하고, 정답 집합과 비교해 누락이 허용 수준인지 확인한다. 소유자별 작은 집합은 `(owner_id, embedding_model, analysis_version)` 필터와 정확 검색을 우선한다. 모델이 바뀌면 벡터 공간을 섞지 않는다. [Supabase 벡터 인덱스](https://supabase.com/docs/guides/ai/vector-indexes) · [HNSW 필터링](https://supabase.com/docs/guides/ai/vector-indexes/hnsw-indexes)

## 부트스트랩 검증

`0013_visual_embeddings_verify.sql`은 확장 위치, 1,536차원 제약, 중복 방지, 두 RPC의 실행 권한, RLS, 소유자 격리, 모델·버전·최소 유사도, 상위 k 제한, 현재 공개 자격, 원본 경로 교체, 운영자 승인 취소, 탈퇴 시 벡터 정리를 확인한다. 2026-12-07 운영 DB에서 롤백 드라이런을 통과한 뒤 0013을 적용했다. 적용 후 검증에서도 `VERIFY_OK`를 확인했으며 검증 픽스처는 롤백했다. [검증 SQL](../../../../supabase/bootstrap/0013_visual_embeddings_verify.sql) · [부트스트랩 규칙](../../../../supabase/bootstrap/AGENTS.md)
