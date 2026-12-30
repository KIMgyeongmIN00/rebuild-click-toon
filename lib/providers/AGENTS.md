루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# lib/providers/ — 이미지 모델 어댑터 · 프롬프트

| 파일 | 하는 일 |
| --- | --- |
| `openai.ts` | gpt-image-2 계열 `images.edit`(기본 `gpt-image-2.6-sunburst`). 작업실 배경 선택을 API `background`로 항상 명시해 보낸다(`backgroundParams`): 투명은 `transparent`+`output_format: png`, 흰색·자동·옛 장면은 `opaque`(sunburst는 미지정이면 투명을 돌려주므로 auto로 두지 않는다). 포즈 생성 크기는 작업실 프레임 픽셀 그대로(`pickPoseOpenAISize`, 비율 일치), 컨셉아트는 표준 3종 |
| `prompt.ts` | `buildPrompt(characters, figures, pose, extra?, styleImage, sceneAnalysis?, sceneFacing?, compositionImage)`: 정체성 유지, ART STYLE, STYLE REFERENCE 블록, FRAMING(캡처 landmarks가 있을 때만), 조명(선화 제외), BACKGROUND(auto/white/transparent), 추가 지시 앞 PRIORITY 줄. 명암 요구는 스타일별 `STYLE_SHADING` 표(`shadingFor`)를 따른다. 검증된 생성 전 분석이 있으면 `Compose for` 줄 뒤, PRIORITY 앞에 SCENE ANALYSIS 블록 |
| `scene-analysis.ts` | QA-02 분석 JSON 계약 v1(zod·strict JSON schema)과 SCENE ANALYSIS 블록, 분석이 없을 때 쓰는 BODY DIRECTION 블록(`sceneFacingLines`, 리그 계산 몸·머리 방향과 카메라 각도만, 같은 자리). 인원·매핑·잘림·스타일·명암은 말하지 않고, 스타일이 금지한 명암·색 단어와 흰 배경일 때 배경 제안은 걸러 낸다 |
| `figure-layout.ts` | 캡처 좌표 → 위치 서술(`describeFigurePlacement`), 신체 지점 → 잘림·샷(`describeFigureFraming`) |
| `retry.ts` | 429·5xx 재시도 |
| `models.ts` | 기본 모델 id(`IMAGE_MODEL_DEFAULT`, `ANALYSIS_MODEL_DEFAULT`, `EMBEDDING_MODEL_DEFAULT`). 이미지·분석 모델은 각 env 설정이 우선 |
| `types.ts`, `index.ts` | 어댑터 계약(선택적 `styleImage`, `compositionImage` 포함), 어댑터 목록(openai만. `Provider`의 "google"은 옛 기록을 읽기 위해 남김) |

## 이미지 순서 = 프롬프트 번호
**캐릭터들(1..N) → 포즈 렌더(N+1) → 선택적 스타일 예시(내 그림체면 1~3장) → 선택적 RAG 구도 참고 → 선택적 뒤 그림.** N은 고유 캐릭터 수다. 한 캐릭터가 피규어 여러 체를 맡아도 레퍼런스는 한 장이고, 장면·매핑·OUTPUT 지시는 피규어 수로 쓴다. 구도 참고는 N+2(스타일 생략) 또는 N+3(스타일 포함)이다. 바꾸면 `prompt.ts`, 어댑터, `types.ts`, 테스트를 같이 바꾼다.

캐릭터 그림(`generateConcept`)은 `mode`로 나뉜다. `create`는 고른 내용으로 그리며 이미지가 없으면 `images.generate`, 있으면 그림체 → 옷 → 분위기 순서로 `images.edit`를 쓴다. `views`는 앞 그림으로 옆(왼쪽)·뒤(오른쪽)를 1536x1024 한 장에 그리고 화면이 반으로 나눈다. 없으면 사진 다듬기(옛 작업).

## 규칙
- 스타일 지시는 `lib/pose/paint-styles.ts`의 `direction`에서만 온다. 스타일을 추가하면 `prompt.ts`의 `STYLE_SHADING`에도 명암 정도(full·minimal·none·own)를 정한다. `sample`은 내 그림체 전용이다 — 공통 문장(조명·OUTPUT)이 스타일과 부딪히지 않게 하는 표다. 예시 그림 속 인물을 따라 그리지 않게 하는 문구를 유지한다.
- 모델·품질 옵션을 바꾸면 추정 원가(`lib/generation/estimated-cost.ts`)와 크레딧 가격 마진을 다시 계산해 사용자에게 보고.
- 프롬프트 변경은 품질에 직접 영향 — 샘플 생성으로 확인(유료, 사용자 확인).
- 테스트: `scripts/test-workshop-tabs.cjs`, `test-prompt-directives.cjs`, `test-provider-audit.cjs`, `test-pre-analysis.cjs`.
- 분석 계약을 바꾸면 `SCENE_ANALYSIS_VERSION`을 올리고 JSON schema·zod·테스트를 함께 바꾼다.
- 생성 작업 또는 실험에서 추적 문맥을 넘기면 OpenAI 요청 시도를 서버 AI 호출 장부에 남긴다. 앱 재시도는 유지하고 SDK 중첩 재시도는 쓰지 않는다. 입력 프롬프트와 이미지는 텍스트 해시·길이, 이미지 역할·바이트 정보로 기록한다.

- 추적하는 호출은 SDK 재시도를 끈다. 재시도는 `retry.ts`의 `withRetry`(타임아웃·409·429·5xx·연결 오류, 3회)가 전부 맡는다.
