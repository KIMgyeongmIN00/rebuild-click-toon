# R2 이미지 이전과 pgvector RAG

> **정정 · OpenAI Embeddings API는 텍스트 입력만 문서화한다. 이미지 픽셀을 직접 임베딩하는 OpenAI 모델은 공식 문서에서 확인되지 않았다.**
>
> **확정** · OpenAI 비전 모델로 기존 장면 분석 JSON v1을 만들고, 리그 기반 BODY DIRECTION을 반영한 포즈·구도 요약을 `text-embedding-3-small`로 임베딩한다. 분석 예시와 생성 참고 검색에 이 임베딩을 사용한다.

확인일 **2026-12-06**. 비전 가이드는 이미지 분석 입력을 Responses 등의 API에 설명하고, Embeddings API의 `input`은 텍스트 문자열 또는 토큰 배열이다. 종합 가격 페이지도 확인했고, 임베딩 단가는 각 공식 모델 페이지의 표준 Embeddings 항목에서 확인했다. [Embeddings 가이드](https://developers.openai.com/api/docs/guides/embeddings) · [모델 목록](https://developers.openai.com/api/docs/models) · [API 가격](https://developers.openai.com/api/docs/pricing) · [Images and vision](https://developers.openai.com/api/docs/guides/images-vision) · [Embeddings API 입력](https://developers.openai.com/api/reference/resources/embeddings/methods/create)

| OpenAI 모델 | 기본 차원 | 표준 입력 100만 토큰당 |
| --- | ---: | ---: |
| [`text-embedding-3-small`](https://developers.openai.com/api/docs/models/text-embedding-3-small) | 1,536 | $0.02 |
| [`text-embedding-3-large`](https://developers.openai.com/api/docs/models/text-embedding-3-large) | 3,072 | $0.13 |
| [`text-embedding-ada-002`](https://developers.openai.com/api/docs/models/text-embedding-ada-002) | 1,536 | $0.10 |

3세대의 두 모델은 `dimensions`로 차원을 줄일 수 있다. [Embeddings 가이드](https://developers.openai.com/api/docs/guides/embeddings)

| 경로 | 제공자와 입력 | 출력 차원 | 표준 요금 (USD) | 레포 외부 의존 추가 |
| --- | --- | --- | --- | --- |
| **채택** · 구조화 분석 → `text-embedding-3-small` | OpenAI · 비전은 이미지, 임베딩은 영어 요약 텍스트 | 1,536 | 임베딩 $0.02/100만 입력 토큰, 신규 비전 분석은 별도 | 없음. 기존 OpenAI 연동 사용 |
| 대안 · `gemini-embedding-2` | Google Gemini API · 이미지, 텍스트, 동영상, 오디오, PDF | 기본 3,072, 권장 768·1,536·3,072 | 이미지 $0.45/100만 입력 토큰(공식 약 $0.00012/장), 텍스트 $0.20/100만 입력 토큰 | 있음. 임베딩용 Google API 인증·운영 의존 추가 |

OpenAI 경로를 채택했다. 기존 서버 검증을 통과한 장면 정보로 검색 근거를 설명할 수 있고, 이미지 분석 예시에도 같은 계약을 쓸 수 있다. Gemini 비교는 모델 선택용이다. [Gemini Embeddings](https://ai.google.dev/gemini-api/docs/embeddings) · [Gemini API 표준 가격](https://ai.google.dev/gemini-api/docs/pricing#gemini-embedding-2)

사진 포즈 분석에서 이미지 의미와 유사한 검수 포즈값을 검색해 추정 AI에 전달하는 것도 RAG의 목적이다. 이 경로와 작품 포즈 예시 축적은 이미지 장면 벡터와 분리된 저장소(0020 `pose_examples`)로 구현했다. [배포 설정](../../../../wrangler.jsonc)에서 사진 검색과 작품 예시 축적을 켰다. [사진 포즈 예시 RAG 계획](../photo-pose/2026-12-08-pose-example-rag-plan.md)

현행 코드의 구성과 권한·폴백 동작은 [시각 RAG 시스템 기술 문서](system-architecture.md)를 참조한다. 새 작품 자동 색인은 [자동 색인 계획](automatic-indexing-plan.md)에 정리했다. 1차 구현을 운영에 적용하고 2026-12-08에 자동 색인을 켰다(일일 상한 5건).

## 목표와 범위

Supabase Storage의 이미지 자산을 R2로 옮기고, 포즈·구도가 비슷한 자산을 Supabase pgvector에서 찾아 장면 분석과 생성의 정확도를 높인다. 분석에는 검증된 JSON 예시를, 생성에는 같은 의도의 이미지 한 장을 쓴다. 공용 검색에는 공개 결과물과 운영자 선정 자산만 넣고, 본인 검색은 서버가 인증한 소유자로 제한한다.

| 단계 | 작업과 완료 기준 |
| --- | --- |
| 1. 저장소 이전 | 복사 목록의 개수·SHA-256 일치, 기존 공개·비공개 읽기 검증, 이중 읽기 관찰 이후 원본 삭제 판단. [R2 이전](storage-r2-migration.md) |
| 2. 벡터 구축 | pgvector와 범위별 RPC를 검증하고 공개 결과물부터 백필. [pgvector](vector-store-pgvector.md) · [임베딩 파이프라인](embedding-pipeline.md) |
| 3. 분석 검색 | 기존 분석 호출에 통과한 예시만 추가. 후보가 없으면 기존 프롬프트 유지. [분석 RAG](rag-usage-analysis.md) |
| 4. 생성 검색 | 같은 의도의 참고만 추가. 7장면 A/B에서 품질·비용·지연·권한 기준 확인. [생성 RAG](rag-usage-generation.md) · [측정 계획](measurement-plan.md) |

## 상태

[작업 결과·월 운영비 계산](2026-12-07-results-and-costs.md)에서 복사·백필 집계와 요금 계산을 확인할 수 있다.

분석과 생성의 검색 플래그는 각각 `PRE_ANALYSIS_RAG`, `GENERATION_RAG`이며 미설정 시 off다. 배포 설정에서는 두 경로를 모두 켰다. 운영 DB에 0013과 0016을 적용했다. R2에 1,116개 복사와 SHA-256 검증을 완료했고 벡터 771개를 백필했다. 모의 A/B는 7개 작업실 장면에서 49개 실행을 기록했다. 실제 임계값의 채택률과 생성 품질은 후속 측정 대상이다. [결정 기록](decisions.md) · [측정 결과](measurement-plan.md)

[이전 기록](storage-r2-migration.md#복사-관찰-삭제)의 이중 읽기는 전환 당시 절차다. 현재 [이미지 저장소](../../../../lib/storage/images.ts)는 R2 전용이다. 매핑이나 객체가 없는 이미지 조회는 404를 반환한다.

- [x] 0013 벡터 검색과 0016 이미지 매핑 스키마 운영 검증.
- [x] 계정 토큰으로 R2 구독을 활성화하고 비공개 버킷에 원본 1,116개 복사 및 해시 검증.
- [x] 분석·생성 RAG 및 7장면 모의 A/B.
- [x] Worker 배포와 [운영 이미지 읽기·캐시 확인](2026-12-07-r2-only-storage.md).
- [x] 검증 목록의 Supabase 원본 정리([전체 TODO의 완료 기록](../../todo.md)).
- [ ] 실제 코퍼스의 검색 채택률과 분석·생성 품질 확인.
