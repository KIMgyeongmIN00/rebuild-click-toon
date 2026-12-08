# RAG 품질·비용 측정 계획

## 고정 입력과 비교군

기존 작업실 캡처 7개에서 시작한다. `front_full`(정면 전신), `side_profile`(측면), `back_full`(후면), `over_shoulder`(어깨너머), `high_3q`(하이앵글), `half_crop`(반신 잘림), `duo_front_back`(2인 배치)이다. 해당 캡처와 출력·파생물은 검색 코퍼스에서 빼서 정답 누출을 막고, 빈 코퍼스와 같은 의도가 확인된 별도 후보 코퍼스를 모두 평가한다. 기존 A/B 1차 판정에서 몸 방향은 off 5/7, 머리 방향은 off 4/7, facing과 full은 모두 7/7이었다. 사례당 한 장으로 얻은 값이다. [7장면 A/B 기록과 fixtures](../generation/verification/2026-12-06-pre-analysis-ab/README.md)

| 비교 | A | B |
| --- | --- | --- |
| 분석 | 기존 `full` 분석, 생성 RAG off | 같은 `full` 분석에 JSON 예시만 추가, 생성 RAG off |
| 생성 | 분석 모드와 분석 결과 고정, 생성 RAG off | 같은 조건에서 참고 이미지 한 장 추가 |

이미지 모델·캐릭터·작업실 캡처·스타일 예시·요청 크기·품질·배경을 고정한다. 기준 비교군은 같은 배치에서 실행하고, 결과를 섞어 사람 평가자가 조건을 모른 채 짝별로 채점한다. 예산 승인 후 가능하면 장면·조건당 3회에서 시작한다. 기존 모델 비교에서 `gpt-image-2.6-sunburst`는 배경 파라미터가 비어 있을 때 흰색 프롬프트에도 투명 RGBA PNG를 반환했다. 현행 어댑터처럼 배경 선택을 명시하고 흰색/투명 기대값과 PNG 알파를 검사한다. [모델 비교](../generation/verification/2026-12-06-image-model-2-6/README.md) · [현행 OpenAI 어댑터](../../../../lib/providers/openai.ts)

## 기록과 합격 기준

기존 A/B의 `runs.jsonl`과 채점 CSV를 재사용한다. 통제된 픽스처의 실행 한 건당 요청 가격(공식 표준가와 사용량으로 계산), 단계별 입력·출력·이미지 토큰, 지연, 공급자 요청 ID, 프롬프트 SHA-256, 검증된 분석 JSON을 기록한다. RAG 단계별 질의·검색 지연, 본인/공용 범위, 채택 여부·유사도·폴백 사유, 참고 이미지 토큰 차이를 추가한다. 실제 사용자 데이터에서는 집계와 코드화된 사유만 남기고 타 사용자의 `user_id`, `character_id`, 전체 프롬프트·경로·개인 이미지·원본 JSON을 로그에 남기지 않는다. [기존 측정 방식](../generation/verification/2026-12-06-pre-analysis-ab/README.md#방법)

| 항목 | 초기 합격 기준 제안 |
| --- | --- |
| 검색과 권한 | 채택 후보의 90% 이상이 평가자가 확인한 같은 의도. 권한 교차 노출 0건. 삭제·공개 해제 직후 검색 제외. 빈 코퍼스·임계값 미달은 기존 프롬프트 및 이미지 배열과 일치. |
| 분석 | 피규어별 몸·머리 방향과 카메라·잘림 정답률이 A 이상이고, 후보가 있는 사례에서 적어도 한 항목이 개선된다. 리그가 검증한 방향과 피규어 수의 새 불일치는 0건. |
| 생성 | 몸·머리 방향과 캐릭터 정체성 정답률이 A 이상이며, 인원·스타일·배경에 새 실패가 없어야 한다. 채택 사례에서 포즈·카메라·잘림·화면 배치 중 적어도 한 항목의 짝별 개선이 회귀보다 많아야 한다. 정체성은 얼굴·헤어·의상으로 평가한다. |
| 지연과 비용 | off/on의 p50·p95, 채택률, 전체 평균 및 채택 건당 추가 비용을 보고한다. 초기 비교 예산안은 p95 증가 10% 이하, 생성 채택 건당 평균 추가 입력 비용 $0.01 이하. |

적중이 드문 초기에는 폴백과 비용만 검증하고 품질 판정은 적중 표본이 모인 뒤 한다. 합격 기준을 넘지 못하거나 권한 회귀가 확인되면 영향받는 플래그 `PRE_ANALYSIS_RAG` 또는 `GENERATION_RAG`를 off로 전환한다. 두 플래그는 기본 off로 두고 각각 끌 수 있게 설계한다. 양쪽 off에서 기존 프롬프트 해시와 이미지 배열이 같고 검색 호출이 없는지 확인한다. 저장소 장애 대응은 [R2 이중 읽기](storage-r2-migration.md#복사-관찰-삭제)를 따른다.

## 2026-12-07 로컬 A/B 결과

작업실 장면 7개를 7가지 조건으로 실행해 49건을 기록했다. 기존 `full` 분석 응답을 각 장면에서 재생하고, 검색 코퍼스는 별도의 합성 후보와 고정 유사도로 구성했다. 분석 검증, 후보 필터링, 공개 여부 재조회와 이미지 어댑터의 입력 배열을 실제 코드로 실행했다. 외부 HTTP 요청과 유료 모델 호출은 0건이었다.

| 조건 | 7개 장면의 결과 |
| --- | --- |
| 두 플래그 off | 임베딩·검색 호출 0건 |
| 빈 코퍼스, 유사도 0.79, 이미지 읽기 도중 공개 해제 | 조건별 7/7에서 분석 요청과 생성 프롬프트의 해시, 생성 이미지 배열이 off와 동일 |
| 분석만 on | 7/7에서 분석 요청에 예시 2개를 추가했다. 재생한 분석 응답의 검증 결과, 생성 프롬프트, 이미지 배열은 off와 동일 |
| 생성만 on | 7/7에서 공용 참고 이미지 1장을 입력 배열 끝에 추가하고 구도 참고 지시를 붙였다. 분석 검증 결과와 크기·품질·배경 파라미터는 off와 동일 |
| 본인 범위에만 후보 존재 | 7/7에서 분석 요청에 본인 예시 1개를 추가했다. 생성 입력에 추가한 이미지는 0장 |

`VISUAL_RAG_AB_OUTPUT_DIR=artifacts/rag/ab node --test scripts/test-visual-rag.cjs`로 재현할 수 있다. `runs.jsonl`에는 장면, 조건, 해시, 입력 이미지 순서, 예시 개수와 검증 결과를 기록한다. 합성 점수로 폴백과 입력 구성을 검증했으며, 실제 코사인 점수 분포·적중률·품질 개선·추가 토큰·공급자 지연·PNG 알파는 미확인이다. 두 플래그는 기본 off다.

## 운영 로그

`PRE_ANALYSIS_RAG`나 `GENERATION_RAG`가 켜져 있으면 생성 실행마다 Workers Logs에 `[rag] retrieval` 한 건이 남는다. 둘 다 꺼져 있으면 남지 않는다. QStash 재시도는 같은 `generationId`에 새 `traceId`로 남는다.

| 항목 | 뜻 |
| --- | --- |
| `generationId`, `traceId` | `ai_call_events`의 `generation_id`, `trace_id`와 같은 값 |
| `paths` | 환경에서 켠 경로(`analysis`, `generation`) |
| `outcome` | 켠 경로의 결과 중 아래 표에서 가장 위의 값 |
| `failedStages` | `scene_query`, `embedding`, `owner_search`, `shared_search`, `source_check`, `image_download`, `unknown` |
| `ownerCandidates`, `sharedCandidates` | 검색 임계값(분석을 켜면 0.80, 생성만이면 0.85) 이상인 행 수. 검색하지 않았거나 실패하면 `null`. 조회 상한은 본인 2, 공용 2~3 |
| `analysisExamples`, `referenceImage` | 분석 호출에 붙인 예시 수, 이미지 호출에 붙인 참고 여부 |
| `analysis`, `generation` | 경로별 `outcome`, `threshold`, `topSimilarity`(임계값 아래 포함), 채택한 `similarities`와 `scopes`(`owner`/`shared`). 점수는 소수 4자리 |
| `durationMs` | 검색에 쓴 시간. 상한 4초 |

| `outcome` | 뜻 |
| --- | --- |
| `adopted` | 예시 또는 참고를 하나 이상 채택. 다른 경로의 실패는 경로별 `outcome`과 `failedStages`로 본다 |
| `timeout` | 4초 예산 초과. `failedStages`는 그때 진행 중이던 단계 |
| `error` | 단계 실패. `[rag retrieval failed]`에 같은 ID와 단계, 오류 코드가 남는다 |
| `source_rejected` | 후보는 골랐지만 자격 재확인에서 제외 |
| `filtered` | 임계값 이상이지만 구도·방향 충돌, 중복, 입력 자체 제외, 분석 JSON 검증으로 제외 |
| `below_threshold` | 검색 결과가 모두 임계값 미만 |
| `no_candidates` | 검색 결과 0건(같은 모델·분석 버전의 자격 있는 벡터 없음) |
| `no_query` | 캡처에서 검색어를 만들 수 없음 |
| `inactive` | 켠 경로를 이 생성에서 쓸 수 없음(컨셉 생성, 분석 모드가 `full`이 아님, OpenAI 외 제공자). 호출 0건 |

모델 호출이 받은 입력은 `ai_call_events`로 대조한다. 같은 `generation_id`·`trace_id`에서 `scene_analysis`의 `input_meta.example_count`는 `analysisExamples`와, `image_generation`의 `input_meta.images`에 `role="rag_reference"`가 있는지는 `referenceImage`와 일치해야 한다. 분석 응답이 검증에 실패해 `facing`으로 대체돼도 `example_count`는 보낸 값 그대로다.
