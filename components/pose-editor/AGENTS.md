# components/pose-editor/ — 3D 편집기

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

작업실과 `/studio/new-rig`가 쓰는 3D 캔버스·조작 패널. 수학·변환은 `lib/pose`.

## 하위 문서
- [workshop/AGENTS.md](./workshop/AGENTS.md) — 작업실 캔버스·툴바·탭(세부조정 마네킹/카메라)·생성 드로어

## 두 리그
| 리그 | 파일 | 상태 |
| --- | --- | --- |
| `ultimate-bony/v1` (`public/models/ultimate-bony.glb`) | `ultimate-*`, `scene.tsx`의 `UltimateRigFigure`, `lib/pose/ultimate-rig*` | 작업실의 새 장면 |
| Bony `skinned-v3` (`public/models/bony.glb`) | `bones.ts`, `figure-mannequin.tsx`, `use-mannequin.ts`, `presets.ts`, `limits.ts`, `duo-presets*` | 옛 장면·프리셋 호환 |

수정 전 `workshop/page.tsx`와 `scene.tsx`에서 어느 경로를 타는지 확인한다. 저장 장면에 두 형식이 모두 있으므로 한쪽을 지우지 않는다.

## 파일

아래 목록에서 `render-mode.tsx`, `ultimate-duo-presets-panel.tsx`, `ultimate-rig-controls.tsx`, `ultimate-rig-presets.tsx`는 작업실에서 쓰지 않는다. [호출 이력과 보존 범위](../../docs/rebuild/common/sprint-L.md)를 확인한다.

| 파일 | 하는 일 |
| --- | --- |
| `scene.tsx`, `scene-figures.tsx`, `capture-readiness.ts` | R3F 캔버스, 카메라, 포즈 렌더 캡처 및 장면 준비 검사, 피규어 배치. `onFrame`(렌더 직후 카메라·캔버스·인물 루트)과 `pointerBlocked`(DOM 오버레이가 포인터를 잡은 동안 3D 히트 없음)는 작업실 관절 점용. `onGesture(active)`는 링 끌기의 시작·끝(작업실이 `history.hold`로 끌기 한 번 = 취소 한 단계) |
| `ultimate-rig-studio.tsx`, `ultimate-rig-controls.tsx`, `ultimate-figure-controls.tsx` | 새 리그 관절 핸들·IK·배치. `UltimateRigFigure`의 `handles`는 기본 `"points"`(3D 점 16개, `/studio/new-rig`·미리보기), 작업실 `scene.tsx`는 `"selected-rings"`(선택 관절의 회전 링만, 점은 `workshop/joint-overlay.tsx`; `PoseScene jointRings`가 꺼지면 링도 없음 — 작업실 Q/W 모드). 관절 제한이 켜져 있으면 머리 링은 한계를 넘긴 만큼 목까지 이어 돌린다(`lib/pose/head-chain.ts`, 한 이벤트에 여러 `onRotate` → 한 번의 실행 취소 단계). 링 끌기는 프레임당 한 번만 계산한다. 접지 그룹의 `userData`에 `model`(GLB 장면)과 `reground()`(다음 프레임에 접지 다시 재기)를 두어 작업실 엉덩이 끌기가 쓴다 |
| `ultimate-rig-presets.tsx`, `ultimate-duo-presets*` | 새 리그 1인·2인 프리셋 |
| `photo-pose-flow.tsx`, `photo-pose-review.tsx` | 사진 업로드 → 확인 창 → `/api/reference-pose` → 인물 선택·검토. 응답 헤더의 피드백 ID가 있으면 검토 창에 결과 평가를 보여 준다(적용·닫기와 무관) |
| `light-pad.tsx`, `canvas-size.tsx`, `distortion-panel.tsx`, `render-mode.tsx` | 조명·비율·렌즈 왜곡·렌더 모드 |
| `busy-overlay.tsx`, `click-runner.tsx`, `runner-physics.ts` | 생성·사진 분석 대기 화면(미니 게임). 취소 버튼이 없으므로 여기서 기다리는 요청은 `lib/ui/with-timeout.ts`로 제한 시간을 둔다. 점프·충돌 수치를 바꾸면 `scripts/test-runner-physics.cjs` |
| `hourly-usage.tsx`, `toolbar-button.tsx`, `accordion.tsx` | 공통 조각 |
| `rig-canvas-help.tsx` | `/studio/new-rig`의 조작 안내·간편 설정. 작업실은 `workshop/canvas-toolbar.tsx`를 쓴다 |
| `pose-inspector.tsx`, `pose-debug-panel.tsx`, `ultimate-rig-lab.tsx` | 개발용 |

## 규칙
- 프레임마다 새 객체를 만들지 않는다. GLB는 `useGLTF` 캐시.
- 캡처 방식 변경: `lib/pose/capture-frame.ts`, `scripts/test-capture-frame.cjs`. 캡처는 같은 틱에 읽은 카메라와 새 리그 피규어의 `landmarks`(머리·가슴·골반 관절, 무릎 중점, 화면상 더 낮은 발목)를 함께 돌려준다(`lib/pose/capture-snapshot.ts`, `scripts/test-capture-snapshot.cjs`).
- 배경 선택(`PoseState.background`: auto·white·transparent)은 `workshop/generation-drawer.tsx`가 라디오 카드로 보여 주고, 서버가 `lib/providers/openai.ts`·`prompt.ts`에서 API `background`와 BACKGROUND 문단으로 옮긴다. 값은 추가만 한다(옛 장면은 없음 = auto). 새 값을 더하면 `feed-detail.tsx`의 라벨도 같이 고친다.
- `<Canvas camera>`는 마운트 때 한 번만 적용된다. 나중에 불러온 카메라(피드 결과, 저장 장면)는 `CameraBridge`의 `restore`로 적용한다. `CameraBridge`는 OrbitControls가 생긴 뒤에 등록하고, 그 전에 들어온 복원은 작업실이 큐(`lib/pose/camera-restore.ts`)에 들고 있다가 적용한다.
