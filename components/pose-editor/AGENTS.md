# components/pose-editor/ — 3D 편집기와 작업실

상위: [../AGENTS.md](../AGENTS.md) · 루트: [../../AGENTS.md](../../AGENTS.md) · 계산 로직: [../../lib/pose/AGENTS.md](../../lib/pose/AGENTS.md)

작업실(`app/(app)/workshop/page.tsx`)과 실험 작업실(`/studio/new-rig`)이 쓰는 3D 캔버스·조작 패널. 수학·변환은 `lib/pose`, 여기는 화면과 상호작용.

## 두 리그

| 리그 | 파일 | 상태 |
| --- | --- | --- |
| `ultimate-bony/v1` (`public/models/ultimate-bony.glb`) | `ultimate-*.tsx/.ts`, `scene.tsx`의 `UltimateRigFigure`, `lib/pose/ultimate-rig*` | 작업실의 새 장면(`createUltimateRigPose`) |
| Bony `skinned-v3` (`public/models/bony.glb`) | `bones.ts`, `figure-mannequin.tsx`, `use-mannequin.ts`, `presets.ts`, `limits.ts`, `duo-presets*` | 옛 장면·프리셋 호환 |

수정 전에 `workshop/page.tsx`와 `scene.tsx`에서 어느 리그 경로를 타는지 확인한다. 저장된 장면은 두 형식이 모두 있으므로 한쪽을 지우지 않는다.

## 파일

| 파일 | 하는 일 |
| --- | --- |
| `scene.tsx`, `scene-figures.tsx` | R3F 캔버스, 카메라, 캡처(생성용 포즈 렌더), 피규어 배치 |
| `ultimate-rig-studio.tsx`, `ultimate-rig-controls.tsx`, `ultimate-figure-controls.tsx` | 새 리그 관절 핸들·IK·배치 조작 |
| `ultimate-rig-presets.tsx`, `ultimate-duo-presets*.ts(x)` | 새 리그 1인·2인 프리셋 |
| `photo-pose-flow.tsx`, `photo-pose-review.tsx` | 사진 업로드 → `/api/reference-pose` → 인물 선택·검토 |
| `light-pad.tsx`, `canvas-size.tsx`, `distortion-panel.tsx`, `render-mode.tsx` | 조명·캔버스 비율·렌즈 왜곡·렌더 모드 |
| `busy-overlay.tsx`, `click-runner.tsx` | 생성 대기 화면(미니 게임) |
| `hourly-usage.tsx` | 시간당 사용량 표시 |
| `toolbar-button.tsx`, `accordion.tsx`, `rig-canvas-help.tsx` | 작업실 공통 조각 |
| `pose-inspector.tsx`, `pose-debug-panel.tsx`, `ultimate-rig-lab.tsx` | 개발용 점검 화면 |

### `workshop/` — 작업실 탭

| 파일 | 하는 일 |
| --- | --- |
| `pose-tab.tsx`, `pose-silhouette.tsx` | 포즈 탭: 프리셋·저장 자세, 막대 인형 아이콘 |
| `character-tab.tsx` | 캐릭터 탭: 피규어 슬롯과 캐릭터 배정(최대 2체, `types/pose.ts`) |
| `generation-drawer.tsx` | 이미지 생성 설정: 01 채색 유형 · 02 표현 방식 · 03 자동 배경 · 04 추가 프롬프트, 초기화, 생성 버튼 |
| `style-picker.tsx` | 01·02 그림 카드. 스타일 정의는 `lib/pose/paint-styles.ts` |
| `light-presets.tsx` | 조명 프리셋 |
| `result-toolbar.tsx` | 결과 다운로드·공개·재시도 |
| `save-scene-dialog.tsx` | 장면·자세 저장 창(태그, 공개) |

## 규칙

- 생성 요청 시 보낼 설정(style, background, figures, 카메라)은 `types/pose.ts` 스키마를 따른다. 새 설정은 optional 필드로 추가하고 저장 장면(`lib/pose/saved-scenes.ts`)·피드 상세(`lib/feed/types.ts`, `lib/server/feed.ts`, `components/home/feed-detail.tsx`)에도 반영.
- 비로그인도 편집은 가능, 업로드·생성은 로그인 후. 로그인 유도 시 현재 장면을 `lib/local/pending.ts`로 보존.
- 3D 렌더링 성능: 프레임마다 새 객체를 만들지 않는다. GLB는 `useGLTF` 캐시 사용.
- 패널 UI는 DESIGN.md의 번호 섹션·선택 상태·접는 패널 규칙.

## 같이 바꿀 것

- 스타일·배경 옵션: `lib/pose/AGENTS.md`, `lib/generation/AGENTS.md`(프롬프트), `scripts/test-workshop-tabs.cjs`.
- 캡처 방식: `lib/pose/capture-frame.ts`, `scripts/test-capture-frame.cjs`.
