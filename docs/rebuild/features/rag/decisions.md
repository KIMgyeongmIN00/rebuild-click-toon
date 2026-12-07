# 이미지 RAG 결정 기록

기록일 2026-12-06.

## 확정

- 이미지 자산은 Supabase Storage에서 Cloudflare R2로 이전한다. 벡터 저장소는 Supabase pgvector다.
- 생성 참고는 사용자가 만들 이미지와 같은 의도(구도, 모델 포즈)의 이미지다. 초기에 맞는 후보가 거의 없어 생성 RAG의 추가 AI 비용은 사실상 임베딩 비용뿐이다. [비용 범위](rag-usage-generation.md#비용)
- 본인 이미지는 비공개여도 본인의 분석·생성에 쓸 수 있다. 본인 검색은 인증된 소유자 ID로 서버에서 필터링한다. 공용 코퍼스는 공개 결과물과 운영자가 고른 운영 자산만 허용한다. 타 사용자의 `user_id`, `character_id`는 응답과 로그에서 제외한다. 공개 결과물은 기존 `/api/public-images/…` 규칙을 따른다.
- 운영 Storage 복사, pgvector 활성화, Supabase 원본 삭제는 사용자 승인 범위다. 실제 실행은 구현 단계에서 [이전 검증](storage-r2-migration.md)과 [롤백 드라이런](vector-store-pgvector.md#부트스트랩-검증)을 거친 뒤 진행한다.

## 사용자 확인 필요

- [ ] **이미지 임베딩 경로** · OpenAI 비전 분석 JSON v1과 리그 BODY DIRECTION을 영어로 요약해 `text-embedding-3-small`로 임베딩하는 제안의 채택 여부. [공식 확인과 비교표](README.md)
- [ ] **외부 제공자 여부** · 외부 멀티모달 임베딩을 별도 평가할지 결정한다. 현재 문서의 구현 절차는 OpenAI 경로를 기준으로 한다.
- [ ] **R2 가격 확인** · Standard 공식 저장·요청 단가는 확인했다. 적용 계정의 무료 한도 잔여량, 예상 월간 요청 및 비용은 미확인이다. 구현 전 계정 기준 비용 전제를 확인한다. [R2 비용](storage-r2-migration.md#비용)
