# 이미지 RAG 결정 기록

최종 확인 2026-12-07.

## 확정

- OpenAI 비전 분석 JSON v1과 리그 BODY DIRECTION을 고정 영어 템플릿에 담아 `text-embedding-3-small`로 임베딩한다. 출력 차원은 1,536이다. [모델 확인](README.md)
- 이미지 자산은 Supabase Storage에서 Cloudflare R2로 이전한다. 벡터 저장소는 Supabase pgvector다.
- 생성 참고는 사용자가 만들 이미지와 같은 의도(구도, 모델 포즈)의 이미지다. 초기에 맞는 후보가 거의 없어 생성 RAG의 추가 AI 비용은 사실상 임베딩 비용뿐이다. [비용 범위](rag-usage-generation.md#비용)
- 본인 비공개 이미지는 본인 요청의 분석 예시에 쓸 수 있다. 생성 참고 이미지는 공용 범위에서 고른다. 본인 검색은 인증된 소유자 ID로 서버에서 필터링한다. 공용 코퍼스는 공개 결과물과 운영자가 고른 운영 자산만 허용한다. 타 사용자의 `user_id`, `character_id`는 응답과 로그에서 제외한다. 공개 결과물은 기존 `/api/public-images/…` 규칙을 따른다.
- 운영 Storage 복사, pgvector 활성화, Supabase 원본 삭제는 사용자 승인 범위다. 실제 실행은 구현 단계에서 [이전 검증](storage-r2-migration.md)과 [롤백 드라이런](vector-store-pgvector.md#부트스트랩-검증)을 거친 뒤 진행한다.

## 남은 운영 확인

- 외부 멀티모달 임베딩 비교는 이번 구현 범위 밖이다.
- [ ] **R2 가격 확인** · Standard 공식 저장·요청 단가는 확인했다. 과금은 계정 월간 사용량에 따른다. 실제 월간 요청 수와 첫 청구서는 아직 확인하지 못했다. [R2 비용](storage-r2-migration.md#비용)

계정 토큰으로 R2 구독을 활성화하고 전용 버킷을 생성했다. 복사 진행과 운영 전환 조건은 이전 문서에 기록한다. [R2 이전](storage-r2-migration.md)
