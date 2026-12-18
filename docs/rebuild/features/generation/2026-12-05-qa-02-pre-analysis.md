# QA-02 생성 전 AI 분석 · 몸·머리 방향 · 구도·색채·스케치 JSON

> 2026-12-16 현행 기준. [배포 설정](../../../../wrangler.jsonc)은 `PRE_ANALYSIS_MODE=full`이다. 아래의 활성화 권고는 당시 기록이다. [분석 RAG](../rag/rag-usage-analysis.md)는 full에서만 동작하며, [원가표](../../../../lib/generation/estimated-cost.ts)에 분석 모델 단가도 반영했다.

2026-12-05 · 브랜치 `feat/qa-02-pre-analysis` · 관련: [QA 백로그 QA-02](../../common/2026-12-05-ai-qa-backlog.md), [포즈 정확도 로드맵 "AI 호출 1 · 생성 전 포즈 분석"](2026-12-04-pose-accuracy-roadmap.md), [QA-11 프롬프트 지시](2026-12-05-qa-11-prompt-directives.md)

## 문제

1. **등을 보이는 마네킹이 앞모습으로 그려진다.** [QA-01·11 실제 생성 비교](verification/2026-12-05-qa-01-11/README.md)에서 등을 보이는 자세 7장 중 6장이 앞모습이었다. QA-11 수정 뒤에도 남은 가장 큰 실패다.
2. **생성 지시에 장면을 읽은 결과가 없다.** 이미지 모델은 캐릭터 레퍼런스, 마네킹 PNG, 고정 문장만 받는다. 몸·머리 방향, 보이는 팔다리, 인물 간 접촉, 카메라 높이, 색채·선화 방향을 장면에 맞게 적어 주는 단계가 없다.

## 원인 분석

| 원인 | 위치 | 설명 |
| --- | --- | --- |
| 방향 정보 없음 | `lib/providers/prompt.ts` | 프롬프트는 "torso orientation을 따라 그려라"라고만 한다. 앞인지 뒤인지 말하지 않는다. 마네킹에는 얼굴이 없어 PNG만으로는 앞뒤를 가리기 어렵고, 이미지 모델은 레퍼런스 시트(정면)의 영향을 받아 앞모습 쪽으로 기운다. |
| 리그 데이터 미사용 | `lib/generation/run.ts` | 워커는 `pose.figures[].ultimateRigPose`(관절 회전)·`rotationY`와 캡처 카메라(QA-01)를 갖고 있지만, 프롬프트에는 화면 위치와 잘림(landmarks)만 넘긴다. 몸이 카메라를 향하는지는 관절과 카메라로 정확히 계산할 수 있는 값인데 계산하지 않았다. |
| 분석 단계 없음 | `lib/generation/run.ts` | 백로그 QA-02와 로드맵 "AI 호출 1"이 요구하는 생성 전 분석 호출과 그 결과의 검증 계약이 없었다. |

## 해결 방안

### 흐름

```
runGeneration (pose 생성)
  ├─ 레퍼런스·스타일·포즈 PNG 다운로드, buildPromptFigures
  ├─ runPreAnalysis  ← 분석 모드가 full일 때만
  │    ├─ scene-facing: 리그 관절 + rotationY + 캡처 카메라 → 몸(가슴)·머리 방향, 카메라 높이 각도
  │    ├─ 분석 모델 호출 1회 (Responses API, strict JSON schema, 20초 제한, 재시도 0)
  │    └─ validateSceneAnalysis: zod 검사 → 서버 스냅샷으로 고정값 덮어쓰기
  └─ 어댑터 generate(sceneAnalysis) → buildPrompt가 SCENE ANALYSIS 블록 추가
```

- 분석 모델: `OPENAI_ANALYSIS_MODEL` → `OPENAI_POSE_MODEL` → `gpt-6.1-terra`(사진 자세 분석 `app/api/reference-pose`와 같은 기본값). `reasoning.effort: low`, `store: false`.
- 분석 입력: 포즈 PNG 1장(캐릭터 이미지는 보내지 않는다 — 방향·구도 판단에 필요 없고 토큰만 는다), 서버 장면 JSON(비율, 카메라와 높이 각도, 렌즈 왜곡, 스타일 ID·지시문·명암 정도, 배경, 조명, 피규어별 캐릭터 이름·화면 위치·색·잘림·landmarks·**리그 계산 방향**·회전·관절 방향 요약), 사용자 추가 지시(따옴표로 감싼 데이터).

### 방향 계산 (`lib/generation/scene-facing.ts`)

피규어 좌표계의 앞(+Z)을 가슴·머리 관절의 누적 회전(`worldQuaternion`)과 `rotationY`로 월드 방향으로 바꾼다. 이 방향과 "피규어 → 카메라" 방향을 바닥 평면에서 비교해 각도(0 = 카메라를 봄, ±180 = 등짐, + = 화면 오른쪽)를 구하고 9개 값으로 나눈다: `front`, `front_3q_to_image_left|right`, `profile_to_image_left|right`, `back_3q_to_image_left|right`, `back`, `unclear`(가슴이 거의 위·아래를 향할 때, 예: 누운 자세). 카메라 높이 각도는 시선의 기울기로 `high`(−15° 미만)·`eye_level`·`low`(+15° 초과)다. 관절이 없는 옛 피규어는 `rotationY`만 써서 `yaw-only` 힌트로 표시한다.

### JSON 계약 v1 (`lib/providers/scene-analysis.ts`)

```
{ version: 1,
  figures: [{ figure, bodyFacing, headFacing, headNote, visibleLimbs[], hiddenLimbs[], screenPosition, gaze }],
  relations: [{ figures: [a, b], contact: none|touching|overlapping|unknown, distance: close|medium|far|unknown, note }],
  composition: { shot: full_body|knees_up|waist_up|chest_up|close_up|mixed, cameraAngle: high|eye_level|low, notes },
  color: { tone, palette[], light }, sketch: { lineWeight: thin|medium|bold, linework },
  background, avoid[], uncertain[] }
```

모든 키가 필수이고 추가 키는 거부한다(strict). 글은 길이 제한(160–240자), 배열은 6–8개 제한이다.

### 서버 검증과 병합 (`validateSceneAnalysis`)

- 스키마 불일치, `figure` 번호가 정확히 1..N이 아님(누락·중복·추가) → 분석 전체를 버린다.
- **서버 고정값이 이긴다.** 인원·캐릭터 배정·스타일·배경 선택은 분석 JSON에 아예 없다. 리그 관절이 있는 피규어의 몸·머리 방향은 리그 계산값으로 덮어쓴다(리그가 `unclear`일 때만 분석값). 카메라 높이 각도는 스냅샷 값으로 덮어쓴다. landmarks로 잘림이 확정되면 분석의 `shot`은 버린다(FRAMING 블록이 정함). 덮어쓴 곳은 `overrides`에 남긴다(예: `figure 1 body: back over front (front/back conflict)`).
- 모델 글에서 `[IMAGE n]` 표기와 줄바꿈·제어 문자를 지운다.

### 프롬프트 병합 (`sceneAnalysisLines`)

`Compose for a … frame.` 뒤, 추가 지시의 PRIORITY 줄 앞에 둔다. 첫 줄이 "몸·머리 방향은 그대로 따르고, 나머지는 포즈 이미지와 위 규칙이 이긴다"고 우선순위를 밝힌다. 뒷모습이면 "draw the back of the shoulders and outfit; the chest is turned away", 머리까지 뒤면 "the face is NOT visible"을 쓴다. QA-11과 부딪히지 않게 다음을 걸러 낸다.

- 명암 정도가 `full`이 아닌 스타일(플랫·심플·선화·원래 그림체)에는 명암 단어(shad·gradient·highlight·rim light 등)가 든 분석 글을 넣지 않는다.
- 흑백·선화에는 색 단어가 든 글을 넣지 않고 색 줄도 쓰지 않는다.
- 스타일 지시가 선 굵기를 정한 경우(bold·thin 등) 분석의 선 굵기를 넣지 않는다.
- 흰 배경을 고른 경우 분석의 배경 제안을 넣지 않는다.
- 인원 수, 매핑, 잘림을 다시 말하지 않는다.

### 실패 정책과 플래그

- 20초 제한, API 오류, JSON 아님, 검증 실패 → 분석 없이 생성한다. `runPreAnalysis`는 throw하지 않는다. 생성 실패·이중 차감의 원인이 되지 않는다(차감은 `enqueue_metered_generation`에서 한 번, 분석은 비용만 든다). 큐 재시도로 이미지 호출이 다시 실행되면 분석도 다시 호출된다.
- 결과 기록: `PreAnalysisRecord`(version, outcome `ok|disabled|timeout|invalid|error`, 모델, 지연, 토큰, request id, 사유, overrides)를 `[generation] pre-analysis` 로그로 남기고 `audit.preAnalysis`에 싣는다. 감사 테이블(`generation_provider_audit`)에는 아직 컬럼이 없어 저장되지 않는다. 분석 블록 자체는 `generations.prompt`에 프롬프트 일부로 저장된다.
- [분석 모드 판정](../../../../lib/generation/pre-analysis.ts)은 유효한 `PRE_ANALYSIS_MODE`를 우선한다. 값이 없거나 유효하지 않으면 옛 `PRE_ANALYSIS_ENABLED=true`는 full로, 그 외에는 off로 처리한다.

## 측정 방법과 성과

**단위 테스트** `scripts/test-pre-analysis.cjs`(스텁 분석 클라이언트, 8개): 리그 방향 계산(앞·뒤·좌우 옆·어깨 너머 머리·뒤쪽 카메라), 카메라 높이 각도, 플래그·모델 대체, 분석 요청에 고정 데이터와 리그 힌트 포함, 유효 JSON 병합 위치(Compose 뒤, PRIORITY 앞)와 분석 없을 때 기존 프롬프트와 동일, 잘못된 JSON·피규어 누락/중복/추가·추가 키·버전·enum 오류·API 오류·타임아웃(50ms 제한에서 즉시 대체) 대체, 고정값 덮어쓰기(리그 방향·카메라 각도·잘림·순서·이미지 라벨 주입), 스타일 24종 전부에서 분석 블록의 명암·색 단어 모순 0. `npx tsc --noEmit`(`.next` 기존 오류 제외), `npm run lint`, `npm test`(277개) 통과.

**유료 비교** [verification/2026-12-05-qa-02-pre-analysis](verification/2026-12-05-qa-02-pre-analysis/README.md): 등을 보이는 같은 렌더로 4사례 × (분석 없음/있음) 8장.

| 지표 | 분석 없음 | 분석 있음 |
| --- | --- | --- |
| 뒷모습으로 그림 | **0 / 4** | **3 / 4** (실패 1건은 리그 없이 PNG만 본 반신에서 분석이 `unclear`) |
| 인원 수 맞음 | 4 / 4 | 4 / 4 |
| 전신 구도 유지 | 3 / 3 | 3 / 3 |
| 플랫 명암 모순 | 없음 | 없음 (분석 블록에서 명암 단어 걸러짐) |
| 추가 지연 | — | 분석 4.5–7.3초, 평균 6.2초 (이미지 49–63초 대비 약 +10%) |
| 추가 토큰 | — | 분석 입력 약 2.7–3.1k, 출력 240–426 · 이미지 입력 텍스트 +233–428 |

표본이 사례당 1장이고 입력이 모두 한 자세에서 나왔다. 방향성은 뚜렷하지만 확정 수치가 아니다.

## 남은 일

> **2026-12-06 후속:** 플래그를 `PRE_ANALYSIS_MODE`(off·facing·full)로 넓혔다. 옛 `PRE_ANALYSIS_ENABLED=true`는 full로 읽고, 기본값은 off다. facing은 분석 호출 없이 리그로 계산한 몸·머리 방향과 카메라 각도 블록(`BODY DIRECTION`)만 붙인다. full은 분석이 실패하면 이 블록으로 대신한다. 실제 작업실 캡처 7건으로 세 모드를 비교한 [A/B 결과](verification/2026-12-06-pre-analysis-ab/README.md)에서 방향이 맞은 건수는 off 5/7(머리 4/7), facing 7/7, full 7/7이었고 회귀는 없었다. 이 결과에 따라 **facing을 기본으로 켜는 안**을 권한다. 아래 항목 중 "정면·옆모습 회귀 확인"과 "분석 없이 방향 줄만 쓰는 안"은 이 실험으로 답했다.

- **플래그 켜기 권고:** 켜는 쪽을 권한다. 단, 정면 자세 회귀를 확인한 뒤에 켠다. 뒷모습 0/4 → 3/4이고 인원·구도·명암 회귀는 보이지 않았다. 비용은 분석 1회(수천 토큰)와 약 6초다. 운영 전환 전에 ① 정면·옆모습 자세 2–3건으로 회귀가 없는지 확인하고(유료, 사용자 승인), ② `gpt-6.1-terra` 단가를 확인해 원가표(`estimated-cost.ts`)에 넣는다. 켜는 방법은 `wrangler.jsonc`의 `PRE_ANALYSIS_ENABLED`를 `"true"`로 바꿔 배포하는 것이다(배포는 승인 필요).
- **리그 방향은 분석 없이도 쓸 수 있다.** 이번 결과에서 실제로 효과를 낸 것은 몸 방향 한 줄이다. 리그가 있는 요청은 서버가 방향을 정확히 계산하므로, 분석 호출 없이 FRAMING 옆에 방향 줄을 넣는 더 싸고 빠른 안(지연 0, 토큰 거의 0)도 있다. 분석 호출은 리그가 없는 옛 요청과 보이는 팔다리·접촉·색채 서술에 쓰인다. 둘 중 무엇을 기본으로 할지 결정이 필요하다.
- 감사 테이블에 분석 컬럼(모델·지연·토큰·outcome)을 추가할지 정한다. 추가하면 `supabase/` 마이그레이션과 `provider-audit.ts` 스키마를 함께 바꾼다(추가만).
- 반신처럼 리그가 없고 단서가 잘린 입력은 분석도 앞뒤를 모른다. 옛 요청(`bones`만 있는 피규어)의 `yaw-only` 힌트가 얼마나 맞는지는 측정하지 않았다.
- 큐 재시도 때 분석을 다시 부르지 않도록 결과를 체크포인트로 저장하는 일은 로드맵 3단계에 남긴다.
