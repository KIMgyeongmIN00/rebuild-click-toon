# QA-03 창작마당 ‘이 구도로 만들기’ 카메라 복원

2026-12-05 · 브랜치 `fix/qa-03-feed-camera-restore` · 관련: [QA 백로그](../../common/2026-12-05-ai-qa-backlog.md) QA-03, [QA-01 카메라 스냅샷](../generation/2026-12-05-qa-01-camera-snapshot.md)

## 문제

홈 카드나 상세의 ‘이 구도로 만들기’로 작업실을 열면 원작의 구도가 화면에 나와야 한다. 경로는 세 가지이고 각각 다르게 동작했다.

1. 공개 결과(`/workshop?from=<id>`): 피규어와 비율은 바뀐다. 카메라는 위치·FOV가 그대로이고 시선점(target)만 원작 값으로 옮겨 갈 수 있었다. 팬·줌·회전한 구도가 재현되지 않는다.
2. 저장 장면(`?saved=<id>`, ★내 자세의 ‘장면 전체’): 카메라를 아예 저장하지 않아서 방문자의 현재 카메라로 열린다.
3. 운영 프리셋(`?preset=`, `?duo=`): 의도적으로 방문자의 카메라를 유지한다. 프리셋에 대표 카메라 값이 없다.

## 원인 분석

| 원인 | 근거 |
| --- | --- |
| `<Canvas camera={…}>`는 마운트할 때 한 번만 적용된다. R3F 9.6.1은 `state.camera`가 없을 때만 카메라를 만들고 옵션을 적용한다. 이후 렌더에서 `camera` prop이 바뀌어도 기존 카메라를 건드리지 않는다. | `components/pose-editor/scene.tsx:139`, `node_modules/@react-three/fiber/dist/events-b389eeca.esm.js` 15656–15681행(“Create default camera, don't overwrite any user-set state”) |
| OrbitControls의 `target`은 일반 prop이라 `pose.camera.target`이 바뀌면 그 값만 컨트롤에 다시 들어간다. 위치·FOV는 그대로라서 시선점만 움직인다. | `scene.tsx:266`, drei `OrbitControls.js`(`<primitive object={controls} {...restProps}>`) |
| `?from=` 복원은 비동기 fetch 뒤에 `setPose({… camera: item.camera ?? current.camera})`만 했다. 라이브 카메라에 적용하는 `cameraAccess.restore` 경로를 거치지 않았다. | 수정 전 `app/(app)/workshop/page.tsx:303` |
| 장면 전체 저장 스키마에 카메라 필드가 없었다. | 수정 전 `lib/pose/saved-scenes.ts:34` |
| `CameraBridge`는 OrbitControls가 생기기 전(`controls`가 null)에도 접근자를 등록했다. 이때의 `restore`는 아무 일도 하지 않으므로, 그 사이에 들어온 복원은 사라진다. 3D 장면은 지연 로드되어 fetch가 먼저 끝날 수 있다. | 수정 전 `scene.tsx:350–364` |
| QA-01 이전 생성 기록의 `pose.camera`는 편집 상태 값이었다. OrbitControls가 되쓰지 않으므로 대부분 `DEFAULT_POSE.camera`이고 실제로 본 구도가 아니다. | [QA-01 문서](../generation/2026-12-05-qa-01-camera-snapshot.md) 원인 분석 |

## 해결 방안

### 1. 불러온 카메라는 라이브 카메라에 `restore`로 적용한다

- 새 파일 `lib/pose/camera-restore.ts`
  - `cameraRestoreQueue()`: 접근자가 등록되기 전에 들어온 복원을 가장 최근 것 하나만 들고 있다가 등록 시 적용한다. 등록 뒤에는 바로 적용한다.
  - `feedResultCamera(camera)`: 공개 결과가 열릴 카메라. 유효하면(QA-01의 `validCaptureCamera` 기준) 그 값, 아니면 `DEFAULT_POSE.camera`의 복사본.
  - `savedSceneCamera(entry)`: 장면 전체 저장의 카메라. 없으면 null(현재 카메라 유지).
- `page.tsx`
  - `registerCamera`가 `cameraAccess`와 함께 큐에도 등록한다(170–172행).
  - `?from=`: `setPose`에서 `camera`를 빼고 `cameraQueue.restore(feedResultCamera(item.camera))`를 부른다(318행). `pose.camera`를 바꾸지 않으므로 OrbitControls `target` prop도 다시 적용되지 않는다. 실행 취소 때 시선점만 되돌아가는 일도 없다. 사진 적용·카메라 각도 저장과 같은 방식이다.
  - 저장 카메라 적용(`entry.scope === "camera"`)도 큐를 거친다(739행). `?saved=` 링크로 카메라 각도 저장을 열 때 장면이 준비되기 전이어도 적용된다.
- `scene.tsx`의 `CameraBridge`는 OrbitControls가 생긴 뒤에만 등록한다(360행). `makeDefault`가 effect에서 `controls`를 채우면 다시 실행되어 등록된다.

### 2. QA-01 이전 결과의 카메라

- 결정: 따로 구분하지 않는다. 저장된 카메라가 유효하면 그대로 적용한다.
- 이유: 옛 기록 대부분은 `DEFAULT_POSE.camera`를 담고 있다. 이 값을 “카메라 없음”으로 처리해도 기본 구도로 열리므로 결과가 같다. 백로그의 “카메라가 없는 옛 작품은 기본 구도로 열고”와도 맞는다.
- 한계: 옛 기록 중 기본값이 아닌 카메라는 이전 `?from=` 복원이 `pose.camera`에 복사해 둔 값일 수 있다. 화면에서 본 구도와 다를 수 있으나 날짜·버전 표시가 없어 구분할 수 없다. 원작의 피규어 배치에 맞춰 저장된 값이라 기본 구도보다 나쁘지 않다고 판단했다.
- 카메라가 없거나 값이 깨진 결과는 방문자의 현재 카메라가 아니라 기본 구도로 연다. 방문자가 직전에 돌려 둔 시점이 섞이지 않게 하려는 것이다.

### 3. 장면 전체 저장에 카메라를 더한다

- `saved-scenes.ts`의 `scope: "scene"`에 선택 필드 `camera`(`savedCameraSchema`, 카메라 각도 저장과 같은 스키마)를 추가했다. 추가만 했으므로 옛 저장은 그대로 읽힌다.
- `savedPayload`가 `camera`를 `saved_poses.data`에 넣는다. 서버 `cleanPayload`(`lib/server/saved-poses.ts`)는 같은 로직을 따로 갖고 있어서 `camera`를 버렸을 것이다. 지금은 `savedPayload`를 그대로 쓴다. 로컬 저장을 계정으로 옮기는 `/api/saved-poses/import`도 같은 함수를 거친다.
- 저장할 때 `cameraAccess.current?.read()`로 라이브 카메라를 함께 저장한다(page.tsx 780행). 읽지 못하면 카메라 없이 저장한다.
- 적용할 때(`applySavedScene`, 내 목록과 공개 `?saved=` 공통)는 카메라가 있으면 큐로 복원하고, 없으면 현재 카메라를 유지한다.
- 공개 응답(`/api/saved-poses/[id]/public`)은 `data`를 펼쳐 돌려주므로 코드 변경 없이 `camera`가 포함된다. `withoutCharacters`가 캐릭터 배정은 계속 지운다.

### 4. 운영 프리셋

- 바꾸지 않았다. `ULTIMATE_RIG_PRESETS`·`ULTIMATE_DUO_PRESETS`에는 대표 카메라 값이 없다. 값을 지어내지 않기 위해 필드도 추가하지 않았다. 남은 일에 적는다.

### 5. 원작자의 캐릭터 배정

- `?from=`은 계속 `characterId: null`로 연다(`lib/server/feed.ts`의 `resultScene`도 null로 읽는다). `?saved=`는 공개 API의 `withoutCharacters`가 지운다. 테스트로 `resultScene` 쪽을 확인했다.

## 측정 방법과 성과

실제로 확인한 것만 적는다.

- 코드 확인: R3F 9.6.1 소스에서 `camera` prop은 `state.camera`가 없을 때만 적용됨을 확인했다(원인 표). drei OrbitControls는 나머지 prop을 `<primitive>`로 넘겨 `target`만 갱신한다.
- 새 테스트 `node --test scripts/test-feed-camera-restore.cjs`: 5개 모두 통과
  - 공개 결과의 저장 카메라 `{position:[1.25,0.8,2.1], target:[0.1,0.95,-0.2], fov:35}`가 `resultScene` → `feedResultCamera`를 거쳐 그대로 나온다.
  - 카메라 없는 결과, `null`, NaN 좌표, QA-01 이전처럼 기본값을 담은 결과는 모두 `DEFAULT_POSE.camera`로 연다. 반환값은 기본값의 복사본이다.
  - 공개 결과의 피규어는 `characterId: null`이다.
  - 카메라 없는 옛 장면 저장은 파싱되고 `savedSceneCamera`가 null이다. `savedPayload`에도 `camera`가 없다. 카메라가 있는 저장은 스키마와 `savedPayload`를 거쳐 값이 유지된다. FOV 200은 거부한다. 카메라 각도 저장에는 영향이 없다.
  - 등록 전 복원은 마지막 값 하나만 등록 시 한 번 적용되고, 재등록 때 다시 적용되지 않는다. 등록 뒤 복원은 바로 적용된다.
- `npx tsc --noEmit`: 오류 0
- `npm run lint`: 통과
- `npm test`: 246개 중 242개 통과. 실패한 4개(`test-guest-editor`, `test-pose-control-panel`, `test-ultimate-handle-ui`, `test-ultimate-pose-storage`)는 `localhost:1059` 개발 서버가 필요한 브라우저 테스트로, `ERR_CONNECTION_REFUSED`로 실패했다. QA-01과 같은 상황이다.
- 브라우저 확인은 하지 못했다. 이 워크트리는 `node_modules`를 상위 저장소에서 심볼릭 링크로 가져왔고, QA-01 기록상 이 구성에서 Turbopack이 `/workshop`에 500을 반환한다. 다른 에이전트와 포트가 겹칠 수 있어 개발 서버도 띄우지 않았다.

## 남은 일

- 브라우저 확인(PC 폭, 390px)
  - 기본값과 다른 팬·회전·줌·FOV로 1인·2인 장면을 생성(QA-01 이후 기록)하고 공개한다. 홈 카드와 상세 각각에서 ‘이 구도로 만들기’를 눌러 작업실 프레임을 원작과 비교한다.
  - 같은 방식으로 장면 전체를 저장·공개하고 `?saved=` 링크와 ★내 자세 목록에서 연다.
  - 카메라 없는 옛 결과가 기본 구도로 열리는지, 카메라 없는 옛 장면 저장이 현재 카메라를 유지하는지 본다.
  - 새로고침 직후(3D 장면이 늦게 뜰 때) 링크를 열어도 카메라가 적용되는지 본다(큐 경로).
  - 출력 비율이 다른 결과(9:16 등)를 열 때 비율 변경과 카메라 복원이 함께 맞는지 본다.
- 운영 프리셋 대표 구도: 프리셋별 카메라 값을 정하면 프리셋 타입에 선택 필드 `camera`를 더하고 `sceneWithComposition` 호출부에서 큐로 복원한다. 값은 기획이 정한다.
- 결정 필요: 불러온 카메라는 실행 취소 대상이 아니다(사진 적용·카메라 각도 저장과 같음). 구도 불러오기를 실행 취소하면 피규어만 돌아간다. 카메라까지 되돌리려면 실행 취소 기록에 라이브 카메라를 넣어야 하며 범위가 크다.
- `pose.camera`는 여전히 라이브 카메라와 다를 수 있다(QA-01과 같은 한계). `?from=`으로 연 뒤 새로고침하면 캔버스는 `pose.camera`로 마운트되므로 원작 구도가 아니라 이전 값으로 열린다.
