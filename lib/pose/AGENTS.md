# lib/pose/ — 리그 · 포즈 계산 · 사진→포즈 · 그림 스타일

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 주제 | 파일 | 메모 |
| --- | --- | --- |
| 새 리그 | `ultimate-rig.ts`, `-limits`, `-ik`, `-commands`, `-presets`, `-semantic-pose`, `-data-map`, `-controls-map`, `-tools`, `-skeleton`, `head-chain.ts` | `ultimate-bony/v1` 전용, 기본 자세 기준 로컬 XYZ 오일러 회전. 제한값·화면 표시는 도(°), 저장값은 라디안. `-controls-map`은 작업실에 노출하는 54개 관절 전부(허리 1~3·목 1~2 포함, 손가락 15개 모두 독립)와 이름·부위·점 크기 등급·굽힘 슬라이더 표시 방향(`scripts/test-ultimate-joint-segments.cjs`가 GLB 스키닝으로 각 관절이 제 마디를 움직이는지 확인), `-skeleton`은 뼈 연결 정보(GLB 노드 이름, 작업실 캔버스에서는 뼈 선을 그리지 않음)과 점 크기·누르기 영역·끌기 문턱, `-tools`는 거울(오일러 `[x,−y,−z]` + `_l`↔`_r`)·한쪽 복사·뒤집기·`base` 초기화·손 모양·쥐기(`scripts/test-ultimate-rig-tools.cjs`, 실제 GLB 계층으로 거울상 확인). 의학적 범위 아님(`docs/rebuild/features/pose-editor/ultimate-rig-*.md`). `-limb-ik`는 해석 2본 IK(위팔·허벅지 + 팔꿈치·무릎, 경첩은 닫힌 식, 폴 벡터 = 팔 가슴 기준·다리 골반 기준, 제한에 막히면 ±15° 단위 스윙 탐색, 손·발의 세계 회전 유지, 오일러 두 해 중 제한 안·이전 값 가까운 쪽, `scripts/test-ultimate-limb-ik.cjs`), `-grounding`은 가장 낮은 정점(CPU 스키닝)·엉덩이 끌기의 루트 위치·바닥 규칙(`scripts/test-ultimate-grounding.cjs`), `-pins`는 손·발 고정(인물 루트 기준, 편집기 상태만, `solvePins`는 닿지 못한 팔다리 `missed`와 손목·발목 제한 때문에 회전을 못 지킨 손·발 `turned`를 따로 알린다, `scripts/test-ultimate-rig-pins.cjs`). 쇄골은 Y·Z ±30·X ±20, 발가락은 X −60~+30(Y·Z 잠금, 분석 문서 5장 질문 3). 사진 자세 프롬프트(`-data-map`의 `PHOTO_RANGES`)는 옛 쇄골·발가락 범위를 쓴다(`scripts/fixtures/reference-pose-prompts-off.json`과 바이트 동일). `head-chain.ts`는 머리 링이 한계를 넘긴 회전을 `neck1` → `neck`에 각자 남은 범위만큼 넘긴다(드래그 시작 값 기준, `scripts/test-head-chain*.cjs`, [QA-07](../../docs/rebuild/features/pose-editor/2026-12-05-qa-07-neck-chain.md)). 사진 추정은 따로 1/3씩 고르게 나눈다(`-data-map`) |
| 옛 리그 | `natural-language-map.ts`, `calculation-guide.ts` | Bony `skinned-v3` |
| 기하 | `axis-drag.ts`(W 화살표: 포인터 광선에서 축 위 위치, `scripts/test-axis-drag.cjs`), `two-bone-ik.ts`, `rig-contact-geometry.ts`, `capture-frame.ts`, `capture-snapshot.ts`, `frame-check.ts`, `pose-silhouette.ts`·`plain-rotation.ts`(홈이 쓰므로 three를 import하지 않는다, `scripts/test-plain-rotation.cjs`) | 위치 기반 근사. `capture-snapshot.ts`는 생성 요청에 캡처 시점 카메라를 싣는다(`pose.camera`는 OrbitControls가 되쓰지 않아 낡음). `frame-check.ts`는 생성 전 "프레임 밖" 확인 여부(머리·가슴이 안이면 의도적 잘림, 머리·골반이 모두 밖이면 확인, `scripts/test-frame-check.cjs`) |
| 사진→포즈 | `mediapipe-ultimate-pose.ts`, `landmark-candidate-adapter.ts`, `reference-pose-guide.ts`, `reference-pose-examples.ts`, `pose-example-seeds.ts`, `reference-camera.ts`, `reference-placement.ts`, `reference-preview.ts`, `photo-scene.ts`, `photo-camera.ts`, `debug-adapter.ts` | 이미지만으로 한 추정은 근사치. 사진의 좌우 각도는 피규어 yaw(`photo-scene.ts`), 높이 각도·렌즈·구도는 적용 시 작업실 카메라(`photo-camera.ts`, 미리보기와 같은 계산). 구도는 사진 속 머리 꼭대기·머리 중심·골반·발 위치(`screen.headTop`·`head`·`pelvis`·`feet`)에 피규어의 같은 점(`poseAnchors`, 실제 마네킹 메시로 잰 비율)이 오도록 거리·위치를 화면 거리 기준 최소제곱으로 푼다. 프레임 밖으로 추정한 점은 가중치를 낮추고, 마네킹 비율(머리가 사람보다 큼)과 맞지 않아 풀리지 않으면 프레임 안의 점만 쓴다. 출력 프레임은 사진 높이에 맞추고(넓은 사진은 인물이 잘리지 않게 좌우를 자름), 캔버스가 프레임보다 좁으면 그만큼 반영. 좌표가 없는 옛 응답은 framing 프리셋. 마네킹 리그 비율을 바꾸면 `poseAnchors`의 HEAD_CENTER·HEAD_TOP을 다시 잰다. 미리보기에서 드래그로 돌린 각도는 확인용이라 작업실로 가져가지 않는다(2026-12-02 결정). `pose-example-seeds.ts`는 유사 예시 검색용 검수 시드 52개(프리셋 36·고정 예시 4·추가 12)이고 뜻은 `scripts/test-pose-example-seeds.cjs`의 관절 위치 계산으로 검증한다. 이 리그는 골반 기울기 한계(±35°) 때문에 눕기·기기를 표현하지 못한다 |
| 사용량 | `reference-pose-usage.ts` | `recordReferencePoseUsage`, 절대 throw하지 않음 |
| 색 | `figure-colors.ts`, `canvas-colors.ts` | 인물 구분색(프롬프트가 색 이름으로 부름)과 3D 재질용 색. CSS 토큰과 같은 값인지 `scripts/test-design-system.cjs`가 확인 |
| 그림 스타일 | `paint-styles.ts` | 아래 |
| 저장 | `saved-poses.ts`, `use-saved-poses.ts`, `saved-scenes.ts`, `storage.ts`, `camera-restore.ts` | 비로그인 localStorage, 로그인은 계정. 리그별 별도 키. 장면 전체 저장은 선택 필드 `camera`(저장 시점 라이브 카메라)를 함께 둔다. 공유·저장 구도의 카메라는 `camera-restore.ts`가 정하고 `CameraAccess.restore`로 적용한다(옛 결과·카메라 없는 결과는 기본 구도, 카메라 없는 옛 장면 저장은 현재 카메라 유지) |
| 이어하기 | `resume-scene.ts` | 내 작품 → 작업실(QA-12). 저장된 `generations.pose`·`extra_prompt`를 장면으로 바꾸는 순수 함수. 삭제된 캐릭터는 미배정, 카메라는 `feedResultCamera`로 정해 `restore`로 적용, 옛 리그·3인·컨셉아트는 열지 않음. 편집 여부 판단 `isSceneEdited`(`scripts/test-resume-workshop.cjs`) |
| 홈 | `home-compositions.ts`, `figure-colors.ts` | 인기 포즈 편집 선정, 피규어 색 순서 |

## 그림 스타일 (`paint-styles.ts`)
- 3단계: 채색 유형 `line`·`mono`·`color` → `STYLE_IDS` → 배경(`pose.background`: `auto`·`white`·`transparent`, 없으면 `auto`).
- 항목: `label`, `hint`, `tone`, `direction`, `reference`(`public/styles/ref/<id>.jpg`), `thumb`(`public/styles/thumb/<id>.jpg`, null이면 "예시 준비 중").
- `color_basic`은 캐릭터 원래 채색, 예시 그림 안 보냄. 선화는 렌더 모드 `sketch`.
- 추가: `STYLE_IDS` + `PAINT_STYLES` + ref(1024px)·thumb(240px). 기획 원본 `docs/request-dev/image-style-request`.
- 폐기: ID를 지우지 않고 `legacy: true` + `currentStyleOf` 후계 매핑.

## 규칙
- AI가 준 관절 ID·각도는 스키마·범위 검증 후 적용. 캐릭터 ID는 AI에게서 받지 않는다.
- 단위를 주석에 적는다(도/라디안, 월드 단위, 키 대비 비율).

## 같이 바꿀 것
- 사진→포즈 등 AI 기능 변경: [AI 품질 고도화](../../docs/rebuild/ai-refinement.md)와 [사진 자세 카메라 개선 기록](../../docs/rebuild/features/photo-pose/refinement-log.md)을 함께 갱신.
- 스타일: `components/pose-editor/workshop/style-picker.tsx`, `lib/providers/prompt.ts`, `scripts/test-workshop-tabs.cjs`.
- 리그: `scripts/test-ultimate-*.cjs`. 사진→포즈: `scripts/test-reference-pose-*.cjs`.
