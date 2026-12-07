[루트 AGENTS.md](../../AGENTS.md)

# lib/rag/ — 시각 참고 검색

- `scene.ts`는 v1 분석을 검증하고 허용된 포즈·구도 어휘만 남긴다. 원본 이미지 분석과 작업실 리그 캡처는 동일한 영어 요약 형식을 사용한다. 템플릿을 바꾸면 기존 벡터와 섞지 않는다.
- `embedding.ts`는 `EMBEDDING_MODEL_DEFAULT`에 텍스트 한 건을 보내고 1,536차원 유한 벡터를 검증한다.
- `runtime.ts`는 기본 off인 `PRE_ANALYSIS_RAG`, `GENERATION_RAG`를 각각 읽는다. 둘 다 off면 검색에 쓰는 API나 DB 호출이 없다. 켜진 경로는 4초 예산을 공유한다.
- `matches.ts`에서 분석 예시는 본인과 공용 범위를 합쳐 최대 두 건(0.80 이상)을 고른다. 생성 참고는 공용 결과 또는 운영자 자산에서 한 장(0.85 이상)을 고른다. DB 조회로 원본 자격과 경로를 재검증하고 후보 메타는 내부에서만 사용한다.
- 테스트는 `node --test scripts/test-visual-rag.cjs`. DB 검증은 `supabase/bootstrap/0013_visual_embeddings_verify.sql`.
