# lib/pose/ — 리그 · 포즈 계산 · 사진→포즈 · 그림 스타일

상위: [../AGENTS.md](../AGENTS.md) · 루트: [../../AGENTS.md](../../AGENTS.md) · 화면: [../../components/pose-editor/AGENTS.md](../../components/pose-editor/AGENTS.md)

## 주제별 파일

| 주제 | 파일 | 메모 |
| --- | --- | --- |
| 새 리그 계약 | `ultimate-rig.ts`, `ultimate-rig-limits.ts`, `ultimate-rig-ik.ts`, `ultimate-rig-commands.ts`, `ultimate-rig-presets.ts`, `ultimate-rig-semantic-pose.ts`, `ultimate-rig-data-map.ts` | `ultimate-bony/v1` 전용. 각도는 이 GLB의 rest pose 기준 도(°). 의학적 가동 범위 아님 (`docs/rebuild/ultimate-rig-*.md`) |
| 옛 리그 | `natural-language-map.ts`, `calculation-guide.ts` | Bony `skinned-v3` |
| 기하 | `two-bone-ik.ts`, `rig-contact-geometry.ts`, `capture-frame.ts`, `pose-silhouette.ts` | 위치 기반 근사. 충돌·스킨 계산 아님 |
| 사진→포즈 | `mediapipe-ultimate-pose.ts`, `landmark-candidate-adapter.ts`, `reference-pose-guide.ts`, `reference-pose-examples.ts`, `reference-camera.ts`, `reference-placement.ts`, `reference-preview.ts`, `photo-scene.ts`, `debug-adapter.ts` | 라우트는 `app/api/reference-pose`. 이미지만으로 한 추정은 근사치다 |
| 사용량 | `reference-pose-usage.ts` | `recordReferencePoseUsage` — 모든 결과(ok·no_person·no_pose·error)를 `reference_pose_usage`에 기록, 절대 throw하지 않음 |
| 그림 스타일 | `paint-styles.ts` | 아래 |
| 저장 | `saved-poses.ts`·`use-saved-poses.ts`(자세), `saved-scenes.ts`(장면), `storage.ts`(작업 중 장면, 리그별 별도 키) | 비로그인은 localStorage, 로그인은 계정 |
| 홈 | `home-compositions.ts`, `figure-colors.ts` | 인기 포즈 편집 선정, 피규어 색 순서 |

## 그림 스타일 (`paint-styles.ts`)

- 선택 3단계: 채색 유형 `line`·`mono`·`color` → 표현 방식 `STYLE_IDS` → 자동 배경(`pose.background`: `auto` | `white`, 없으면 옛 동작) + 추가 프롬프트.
- 각 스타일: `label`, `hint`, `tone`, `direction`(프롬프트 지시), `reference`(`public/styles/ref/<id>.jpg`, 모델에 STYLE REFERENCE로 보냄), `thumb`(`public/styles/thumb/<id>.jpg`, null이면 "예시 준비 중").
- `color_basic`: 캐릭터 원래 채색 유지, 예시 그림 보내지 않음. 선화 유형은 렌더 모드 `sketch`.
- **새 스타일 추가:** `STYLE_IDS` + `PAINT_STYLES` 항목 + ref(1024px)·thumb(240px) 이미지. 기획 원본은 `docs/request-dev/image-style-request`.
- **스타일 폐기:** ID를 지우지 않는다. `legacy: true`로 옮기고 `currentStyleOf`에 후계 스타일을 매핑(옛 생성·저장 장면·피드가 계속 읽힌다).

## 규칙

- AI가 돌려준 값(관절 ID, 각도)은 신뢰하지 않는다 — 스키마·범위 검증 후 적용. 캐릭터 ID는 AI에게서 받지 않는다.
- 단위를 주석에 적는다(도/라디안, 월드 단위, 키 대비 비율).
- 사진은 포즈 추정에만 쓰고 저장 범위는 `/policy/photo`와 일치시킨다.

## 같이 바꿀 것

- 스타일: `components/pose-editor/workshop/style-picker.tsx`, `lib/providers/prompt.ts`, `scripts/test-workshop-tabs.cjs`.
- 리그 한계·프리셋: `scripts/test-ultimate-*.cjs`, `docs/rebuild/ultimate-rig-joint-limits.md`.
- 사진→포즈: `scripts/test-reference-pose-*.cjs`, `scripts/evaluate-reference-pose.mjs`.
