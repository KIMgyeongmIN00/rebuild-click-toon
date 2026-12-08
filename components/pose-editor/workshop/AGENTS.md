# components/pose-editor/workshop/ — 작업실 탭

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
| `workshop-canvas.tsx` | 가운데 캔버스: 3D 장면, 출력 프레임, 결과 겹쳐 보기·비교, 툴바, 관절 안내 한 줄 |
| `canvas-toolbar.tsx`, `bone-broken-icon.tsx` | 캔버스 툴바: 되돌리기·다시·사진 · 보기 ▾(관절 점 상시 표시, 손·발 점 드래그) · 관절 회전 제한(켜짐 lucide `Bone`, 꺼짐 부러진 뼈) / 결과 보기 · `?` 안내. `?` 키로 안내, Esc로 메뉴 닫기 |
| `adjust-tab.tsx` | 세부조정 탭: 편집할 인물 → 안쪽 탭 마네킹 / 카메라(인물 배치·렌즈 왜곡·비율·조명). 이전 모델 인물은 마네킹 탭에 "새 모델로 전환"만 |
| `mannequin-panel.tsx`, `body-map.tsx`, `joint-card.tsx`, `pose-tool-cards.tsx` | 마네킹 탭: 바디맵(몸 21점 + 손 지도 15점×2, 선택 전용, 캔버스와 같은 `selection.bone`), 선택 관절 카드(축 슬라이더, 관절·부위 초기화), 손 모양, 포즈 도구. 관절 목록·이름은 `lib/pose/ultimate-rig-controls-map.ts`, 계산은 `lib/pose/ultimate-rig-tools.ts` |
| `pose-tab.tsx`, `pose-silhouette.tsx` | 포즈 탭: 프리셋·저장 자세, 막대 인형 아이콘 |
| `character-tab.tsx` | 피규어 슬롯과 캐릭터 배정(최대 2체) |
| `generation-drawer.tsx` | 이미지 생성 설정: 01 채색 유형 · 02 표현 방식 · 03 배경(자동·흰색·투명 3택, 라디오 카드) · 04 추가 프롬프트, 초기화, 생성 버튼(접힌 상태 요약 없음) |
| `style-picker.tsx` | 01·02 그림 카드, `styleSample()`(옛 스타일 예시 포함) |
| `light-presets.tsx` | 조명 프리셋 |
| `result-toolbar.tsx` | 결과 다운로드·공개·재시도, 결과 평가(`components/result-feedback.tsx`, 내 작품과 같은 값) |
| `save-scene-dialog.tsx` | 장면·자세 저장 창(태그, 공개) |
| `resume-generation-dialog.tsx` | 로그인 전 생성 요청을 로그인 후 이어서 생성할지 묻는 창(자동 생성 금지) |

## 규칙
- 생성 설정 기획 원본: `docs/request-dev/image-style-request`. 섹션 번호·구분선·선택 카드 모양은 DESIGN.md.
- 스타일 목록은 `lib/pose/paint-styles.ts`에서만 가져온다. 여기 하드코딩 금지.
- 새 설정 항목은 `types/pose.ts`(optional) → 작업실 저장 설정 → 피드 상세(`components/home/feed-detail.tsx`)까지 이어 준다.

- 마네킹 탭의 모든 편집은 선택 인물의 `ultimateRigPose` 전체를 새로 넘긴다(`onChange`). 회전은 오일러 채널을 직접 고치고 쿼터니언을 거치지 않는다(분석 문서 4.2). 보기 옵션·패널 접기·포즈 복사본은 편집기 상태라 저장하지 않는다.
- "초기화"는 `base` 프리셋(팔 내린 기본 서기)으로 간다. 첫 화면·`DEFAULT_POSE`는 T 포즈 그대로.
- 바디맵의 팔다리 선은 그 마디를 움직이는 관절 쪽이 두껍다(위팔 어깨, 아래팔 팔꿈치, 허벅지 골반, 정강이 무릎). 약지·소지는 중지를 따라가지 않는다(2026-12-08 결정).

## 같이 바꿀 것
- 툴바·세부조정 구성: `scripts/test-pose-control-panel.cjs`.
- `scripts/test-workshop-tabs.cjs`, `lib/providers/prompt.ts`.
