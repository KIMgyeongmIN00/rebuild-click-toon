# QA-01 생성 요청의 카메라 스냅샷과 출력 비율

2026-12-05 · 브랜치 `fix/qa-01-camera-snapshot` · 관련: [QA 백로그](../../common/2026-12-05-ai-qa-backlog.md) QA-01, [포즈 정확도 로드맵](2026-12-04-pose-accuracy-roadmap.md) 1단계

## 문제 (재현 조건)

1. 작업실에서 장면을 연다. 사진으로 자세를 적용하거나 저장 장면을 불러오면 카메라가 정해진다.
2. 마우스나 터치로 줌·팬·회전을 해서 구도를 바꾼다. 예를 들어 반신만 보이게 가까이 당긴다.
3. 생성 버튼을 누른다.
   - 전송한 포즈 PNG에는 바뀐 구도가 담긴다.
   - 요청 본문의 `pose.camera`와 서버에 저장되는 `generations.pose.camera`에는 바꾸기 전 카메라가 남는다. 저장 입력만으로는 사용자가 어떤 프레임을 보고 생성했는지 복원할 수 없다.
4. 출력 비율을 3:4·9:16(세로) 또는 4:3·16:9(가로)로 고르고 OpenAI로 생성한다. 결과 이미지는 2:3이나 3:2로 나온다. 작업실 프레임과 비율이 달라서 모델이 위·아래나 좌우를 새로 채운다. 반신 구도가 전신으로 바뀔 여지가 여기서 생긴다.

## 원인 분석

| 원인 | 근거 |
| --- | --- |
| OrbitControls는 카메라 상태를 `pose.camera`에 되쓰지 않는다. 라이브 카메라는 `CameraAccess.read()`로만 읽을 수 있다. | `types/pose.ts` 180–183행(`figureLayoutSchema` 위 주석), `components/pose-editor/scene.tsx`의 `CameraBridge`(수정 전 341–346행) |
| 생성 요청이 편집 상태의 `pose`를 그대로 보냈다. | `app/(app)/workshop/page.tsx` 수정 전 952행 `pose: { ...pose, mannequinColors: … }` |
| 캡처 함수가 픽셀과 피규어 배치만 돌려주고 카메라는 돌려주지 않았다. | `scene.tsx` 수정 전 `CaptureResult = { dataUrl, layout }`(29행), `CaptureBinder` 반환값(456행) |
| OpenAI 크기를 표준 3종 중에서만 골랐다. 3:4와 9:16은 `1024x1536`, 4:3과 16:9는 `1536x1024`로 요청했다. | `lib/providers/openai.ts` 수정 전 110–119행 `pickOpenAISize` |
| 작업실 프레임 비율은 `CANVAS_SIZES`의 `w/h`다. 9:16은 당시 `768x1344`(4:7, 0.5714), 16:9는 `1344x768`(1.75)였다. 2026-12-05 후속 수정으로 각각 `864x1536`·`1536x864`(정확한 9:16·16:9)로 바꿨다. | `types/pose.ts` 26–32행, `page.tsx`의 `arNum = dims.w / dims.h` |

## 해결 방안

### 1. 캡처 시점 카메라를 요청에 싣는다

- `scene.tsx`의 `CaptureBinder`가 `gl.render` 직전에 같은 동기 틱에서 카메라 위치, OrbitControls의 시선점, FOV를 읽는다. 이 값을 `CaptureResult.camera`로 돌려준다. 렌즈 왜곡을 적용하는 `await`보다 앞이므로, 읽은 카메라는 PNG에 그려진 시점과 같다. 읽기 함수 `readCamera`는 `CameraBridge`와 같이 쓴다.
- `page.tsx`의 `captureFinal`이 이 카메라를 넘기고, `generate`는 `generationPose(pose, camera)`로 요청할 `pose`를 만든다. 편집 상태의 `pose`는 그대로 둔다. 기존의 `mannequinColors` 규칙도 이 헬퍼로 옮겼다.
- 새 파일 `lib/pose/capture-snapshot.ts`
  - `validCaptureCamera`: 좌표가 유한하고 FOV가 스키마 범위(10–120) 안일 때만 카메라를 쓴다. 범위를 벗어난 값을 보내면 서버 `parsePoseState`가 장면 전체를 `DEFAULT_POSE`로 바꾸기 때문이다. 이때는 기존 `pose.camera`를 유지한다.
  - `generationPose`: 요청용 `pose`를 만든다.
- 스키마는 바꾸지 않았다. `camera` 필드는 원래 있었고 값만 실제 카메라로 바뀐다. 옛 기록은 그대로 읽힌다.
- 채택하지 않은 방안
  - 페이지에서 `cameraAccess.current.read()`를 따로 호출하는 방식: 캡처와 다른 시점에 읽게 될 수 있다.
  - 카메라를 바꿀 때마다 `pose.camera`에 되쓰는 방식: 프레임마다 상태가 갱신되고 실행 취소 기록이 오염된다. `restore` 흐름에도 영향이 커서 이번 범위에서 뺐다.

### 2. 캡처 배치에 `landmarks`를 채운다

- 새 리그(`ultimate`) 피규어에 한해 관절의 월드 좌표를 투영한다. `frameCoordinates`로 출력 프레임 정규화 좌표 `[x, y]`를 구하며, 기준은 기존 `x`·`y`와 같다.
  - `head`: `Head` 관절. 목과 머리가 만나는 점이다. 머리 중심이 아니다.
  - `chest`: `Chest` 관절
  - `hips`: `Hips` 루트 관절
  - `knees`: 좌우 무릎(`LeftLowerLeg`, `RightLowerLeg`)의 화면상 중점
  - `feet`: 좌우 발목(`LeftFoot`, `RightFoot`) 가운데 화면에서 더 아래(y가 큰 쪽)에 있는 점. 전신이 담겼는지는 아래 가장자리에 가까운 발이 결정한다. 중점을 쓰면 한 발이 잘려도 전신으로 판정될 수 있다.
- 카메라 뒤에 있는 점(NDC z > 1)이나 찾지 못한 관절은 뺀다. 구 리그(`skinned-v3`)는 뼈 이름이 달라서 `landmarks`를 생략한다(스키마상 선택 필드).
- 서버 쪽 `app/api/generate/route.ts`(`z.array(figureLayoutSchema)`)와 `lib/generation/run.ts`는 같은 스키마로 파싱한다. `landmarks`가 스키마에 있으므로 제거되지 않는다. 테스트로 확인했고 코드는 바꾸지 않았다.
- 프롬프트에서 `landmarks`를 쓰는 일은 이 작업에 포함하지 않았다(`prompt.ts`, `figure-layout.ts`는 담당 밖).

### 3. 출력 비율

- 확인한 내용
  - `openai` SDK 6.37의 `ImageEditParamsBase.size` 주석(`node_modules/openai/resources/images.d.ts` 527–538행): "For `gpt-image-2` … arbitrary resolutions are supported as `WIDTHxHEIGHT` … divisible by 16 and the requested aspect ratio must be between 1:3 and 3:1 … maximum supported resolution is `3840x2160` … must also satisfy the model's current pixel and edge limits." 편집 엔드포인트의 파라미터에 달린 설명이다.
  - OpenAI 이미지 생성 가이드: 최소 655,360px, 최대 8,294,400px, 긴 변 3840px 이하. 페이지의 해당 부분은 요약 도구를 거쳐 읽었으므로 원문 문장과 대조하지 못했다.
  - 실제 API 호출은 하지 않았다.
- 변경
  - `pickPoseOpenAISize(size, model)`: 모델이 `gpt-image-2` 계열이고 위 조건을 모두 만족하면 작업실 프레임의 픽셀 크기를 그대로 요청한다.
  - `CANVAS_SIZES` 5종은 모두 조건을 만족한다. 요청 크기는 `1024x1024`, `864x1152`, `1152x864`, `864x1536`, `1536x864`이다(후속 수정 반영).
  - 조건을 벗어나거나 다른 모델이면 기존 표준 3종으로 돌아간다.
- 컨셉아트(`generateConcept`)는 작업실 프레임과 비교하는 출력이 아니어서 기존 `pickOpenAISize`를 유지했다.
- 로드맵의 9:16·16:9 크기와 다른 점
  - 로드맵은 `864x1536`·`1536x864`(정확한 16:9)를 제안했다.
  - 처음에는 작업실의 `768x1344`(4:7) 프레임에 맞췄다. 후속 수정에서 `CANVAS_SIZES`를 정확한 9:16·16:9(`864x1536`·`1536x864`)로 바꿔 Google 생성의 비율 라벨과도 일치시켰다. 저장된 장면의 `aspect` 값은 그대로라 옛 장면도 같은 이름으로 열린다.
  - `CANVAS_SIZES`를 `864x1536`·`1536x864`로 바꾸면 OpenAI 요청도 따라서 바뀐다. 두 크기 모두 유효하며 테스트로 확인했다.
- Google(`lib/providers/google.ts` 61·92행)은 `imageConfig.aspectRatio`에 라벨(`"9:16"` 등)을 넘긴다. 1:1·3:4·4:3은 정확하다. 9:16과 16:9는 라벨 비율이 캡처 프레임(4:7, 7:4)과 ±1.6% 다르다. `CANVAS_SIZES`를 진짜 16:9로 바꾸면 이 차이도 사라진다.

## 측정 방법과 성과

측정은 `node --test scripts/test-capture-snapshot.cjs`로 했다. `QA01_PRINT=1`을 붙이면 표를 출력한다. 비율 오차는 `요청 크기 비율 ÷ 작업실 프레임 비율 − 1`이다.

| 출력 비율 | 프레임 w/h | 수정 전 요청 | 수정 전 오차 | 수정 후 요청 | 수정 후 오차 |
| --- | --- | --- | --- | --- | --- |
| 1:1 | 1.0000 | 1024x1024 | 0% | 1024x1024 | 0% |
| 3:4 | 0.7500 | 1024x1536 | −11.1% | 864x1152 | 0% |
| 4:3 | 1.3333 | 1536x1024 | +12.5% | 1152x864 | 0% |
| 9:16 | 0.5625 | 1024x1536 | +18.5% | 864x1536 | 0% |
| 16:9 | 1.7778 | 1536x1024 | −15.6% | 1536x864 | 0% |

- 카메라: 테스트에서 라이브 카메라 `{position:[1.25,0.8,2.1], target:[0.1,0.95,-0.2], fov:45}`로 요청을 만들고 JSON 직렬화 → `parsePoseState`를 거쳤다. 저장되는 `camera`가 라이브 값과 정확히 같았고, 기본값 `[0,1.4,4]/[0,1,0]/50`과 달랐다.
  - 카메라가 없거나 FOV가 5·130이거나 좌표에 NaN이 있으면 기존 카메라를 유지했고 장면도 정상 파싱됐다.
  - 수정 전에는 요청 `pose.camera`가 항상 편집 상태의 값이었다. 코드 경로상 확인한 사실이며 테스트로 재현하지는 않았다.
- `landmarks`가 서버 레이아웃 스키마를 거쳐도 그대로 남고, 없는 옛 형식도 통과함을 확인했다.
- 검사 결과
  - `npx tsc --noEmit`: 오류 0
  - `npm run lint`: 통과
  - `npm test`: 231개 중 227개 통과. 새 테스트 8개는 모두 통과했다.
  - 실패한 4개(`test-guest-editor`, `test-pose-control-panel`, `test-ultimate-handle-ui`, `test-ultimate-pose-storage`)는 `localhost:1059`의 개발 서버가 필요한 브라우저 테스트다. 서버가 없어서 `ERR_CONNECTION_REFUSED`로 실패했다.
- 개발 서버 확인: 이 워크트리에는 `node_modules`가 없어서 상위 저장소의 것을 심볼릭 링크로 연결했다. Turbopack이 루트 밖의 `next` 패키지를 찾지 못해 `/workshop`이 500을 반환했다. 브라우저 확인은 하지 못했다.

## 남은 일

- 브라우저 확인(PC 폭, 390px)
  - 줌·팬 후 생성했을 때 요청 본문의 `pose.camera`가 화면 카메라와 같은지 본다.
  - 2인 장면에서 `landmarks` 값이 마네킹의 실제 위치와 맞는지 본다.
  - 사진 적용 → 수동 조정 → 생성 순서로 전송 PNG와 저장 카메라를 대조한다.
- 유료 호출 확인(사용자 승인 필요)
  - `864x1152`·`1152x864`·`864x1536`·`1536x864` 요청이 `images.edit`에서 실제로 받아들여지는지 확인한다.
  - 결과 이미지의 비율과 반신 구도가 유지되는지 확인한다.
  - 크기별 출력 토큰과 추정 원가를 기록한다. 픽셀 수는 3:4·4:3이 1,572,864 → 995,328(−36.7%), 9:16·16:9가 1,572,864 → 1,032,192(−34.4%)로 줄었다. 원가와 해상도가 모두 바뀔 수 있지만 측정하지 않았다.
- 결정 필요
  - `CANVAS_SIZES` 9:16·16:9를 진짜 16:9(`864x1536`·`1536x864`)로 바꿀지. 캡처 프레임, Google 비율 라벨, 저장된 옛 장면의 표시에 함께 영향을 준다.
  - 해상도를 낮추지 않으려면 3:4를 `1152x1536`처럼 더 큰 정확 비율 크기로 요청할지. 원가와 함께 결정해야 한다.
- `landmarks`를 프롬프트의 반신·전신 지시에 연결한다(`prompt.ts`, `figure-layout.ts` 담당 작업).
- 생성 기록 비교 화면에서 결과 비율을 표시하는 코드가 `resultAspect` 기준으로 맞는지 확인한다. 화면 코드는 이번에 바꾸지 않았다.

## 실제 생성 확인 (2026-12-05)

사용자 승인 후 유료 호출 7장으로 전후를 비교했다. 결과와 한계는 [실제 생성 전후 비교](verification/2026-12-05-qa-01-11/README.md)에 있다.
