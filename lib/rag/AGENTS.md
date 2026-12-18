[루트 AGENTS.md](../../AGENTS.md)

# lib/rag/ — 시각 참고 검색

- `scene.ts`는 v1 분석을 검증하고 허용된 포즈·구도 어휘만 남긴다. 원본 이미지 분석과 작업실 리그 캡처는 동일한 영어 요약 형식을 사용한다. 템플릿을 바꾸면 기존 벡터와 섞지 않는다.
- `embedding.ts`는 `EMBEDDING_MODEL_DEFAULT`에 텍스트 한 건을 보내고 1,536차원 유한 벡터를 검증한다. 응답을 벡터로 줄이기 전에 모델 사용량과 입출력 메타데이터를 `ai_call_events`에 기록한다. 실시간 질의는 생성 ID, 백필은 같은 입력 그룹의 추적 ID로 연결한다.
- `runtime.ts`는 `PRE_ANALYSIS_RAG`, `GENERATION_RAG`를 각각 읽는다. 운영 서비스의 RAG는 활성화되어 있다(2026-12-09 사용자 확인). 코드에서 각 변수가 미설정이면 해당 경로는 꺼진다. 둘 다 off면 검색에 쓰는 API나 DB 호출이 없다. 켜진 경로는 4초 예산을 공유한다.
- `matches.ts`에서 분석 예시는 본인과 공용 범위를 합쳐 최대 두 건(0.80 이상)을 고른다. 생성 참고는 공용 결과 또는 운영자 자산에서 한 장(0.85 이상)을 고른다. DB 조회로 원본 자격과 경로를 재검증하고 후보 메타는 내부에서만 사용한다.
- 자동 색인(새 포즈 결과만): 0019 트리거가 완료와 같은 트랜잭션에서 `visual_index_jobs`를 기록한다. `index-queue.ts`는 설정(`RAG_AUTO_INDEX="true"`일 때만 유료 호출, 검색 플래그와 독립, 일일·동시·시도 상한)과 reap에서 부르는 발행·공개 범위 갱신, `index-job.ts`는 claim/lease → 원본 재확인 → 분석·요약·임베딩 → DB 함수로 저장한다. 생성 행·크레딧은 건드리지 않는다. `index-image.ts`는 디코딩 없이 형식·크기 확인과 메타데이터 제거만 한다(Worker에서 `sharp` 불가). 설계·위험은 [자동 색인 계획](../../docs/rebuild/features/rag/automatic-indexing-plan.md).
- 사진 포즈 예시(0020 `pose_examples`, 이미지 장면 벡터와 별도 표·검색): `pose-example-summary.ts`는 리그 포즈와 사진 관찰 `poseKey`를 같은 고정 어휘·요약으로 바꾼다(좌우는 인물 자신의 좌우, 골반 yaw 무시). 바꾸면 `POSE_SUMMARY_VERSION`을 올리고 섞지 않는다. `pose-example-search.ts`는 `PHOTO_POSE_RAG`, 벡터 검색 뒤 어휘 일치·자세 유형으로 거르고 실패하면 고정 예시로 돌아간다. 예시 이름은 코드(시드 뜻)나 고정 어휘에서만 쓴다. `pose-example-index.ts`는 0019와 같은 완료 시점에 기록된 별도 작업(`pose_example_jobs`)을 처리한다: 저장된 인물별 리그 포즈 → 기본 자세·옛 리그·비유한·중복 제외 → 임베딩만(비전 호출 없음) → 임대 아래 저장. 스위치는 `RAG_AUTO_INDEX`, 일일 상한은 `RAG_AUTO_INDEX_POSE_DAILY_LIMIT`(기본 200). 이미지 단계와 따로 재시도한다. 계획은 [사진 포즈 예시 RAG](../../docs/rebuild/features/photo-pose/2026-12-08-pose-example-rag-plan.md).
- `geometry-analysis.ts`는 백필과 자동 색인이 함께 쓰는 분석 지시문·요청 형식·비용 산식이다. 바꾸면 분석 버전과 재색인을 같이 정한다.
- 플래그가 하나라도 켜진 생성은 `[rag] retrieval` 한 줄을 남기고 같은 요약을 `audit.rag`에 담는다. 단계 실패와 시간 초과는 `[rag retrieval failed]`에 단계와 오류 코드만 남긴다. 로그에 원본·소유자 ID, 경로, URL, 프롬프트, 분석 JSON, 오류 메시지를 넣지 않는다. 항목과 판정은 [운영 로그](../../docs/rebuild/features/rag/measurement-plan.md#운영-로그).
- 검색 RPC에는 `p_min_similarity=-1`을 보내고 임계값은 `matches.ts`가 적용한다. 채택 결과는 같고, 임계값 아래의 최고 점수를 기록할 수 있다.
- 테스트는 `node --test scripts/test-visual-rag.cjs scripts/test-rag-logging.cjs scripts/test-rag-auto-index.cjs`. DB 검증은 `supabase/bootstrap/0013_visual_embeddings_verify.sql`.

검색 회귀는 `scripts/test-quality-eval-{factorial,duo-style,photo-pose}.cjs`에서 분석과 생성 검색 조건을 분리해 검증한다.
